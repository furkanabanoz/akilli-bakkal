import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { addCalendarDays, istanbulDateKey, istanbulDayStart } from "./time";

export async function getCapitalClass(storeId: string, productId: string) {
  const [result] = await prisma.$queryRaw<{
    inventoryValue: Prisma.Decimal; total: Prisma.Decimal; products: number; before: Prisma.Decimal;
  }[]>`
    WITH eligible AS (
      SELECT p.id, i."inventoryValue" AS "inventoryValue"
      FROM "Product" p JOIN "Inventory" i ON i."productId"=p.id AND i."storeId"=p."storeId"
      WHERE p."storeId"=${storeId} AND p.active AND i.quantity>0 AND i."inventoryValue">0
    ), ranked AS (
      SELECT id,"inventoryValue", (COUNT(*) OVER ())::int AS products,
         SUM("inventoryValue") OVER () AS total,
         COALESCE(SUM("inventoryValue") OVER (ORDER BY "inventoryValue" DESC,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS before
      FROM eligible
    )
    SELECT "inventoryValue",total,products,before FROM ranked WHERE id=${productId}
  `;
  if (!result) return null;
  const shareBefore = result.before.div(result.total);
  return {
    class: shareBefore.lt("0.8") ? "A" : shareBefore.lt("0.95") ? "B" : "C",
    value: result.inventoryValue,
    share: result.inventoryValue.div(result.total).mul(100),
    products: result.products,
  };
}


export async function getCapitalOverview(storeId: string) {
  return prisma.$queryRaw<{ bucket: string; products: number; value: Prisma.Decimal }[]>`
    WITH eligible AS (
      SELECT p.id, i."inventoryValue" AS value
      FROM "Product" p JOIN "Inventory" i ON i."productId"=p.id AND i."storeId"=p."storeId"
      WHERE p."storeId"=${storeId} AND p.active AND i.quantity>0 AND i."inventoryValue">0
    ), ranked AS (
      SELECT value, SUM(value) OVER () AS total,
        COALESCE(SUM(value) OVER (ORDER BY value DESC,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS prior
      FROM eligible
    ), classified AS (
      SELECT CASE WHEN prior < total*0.8 THEN 'A' WHEN prior < total*0.95 THEN 'B' ELSE 'C' END AS bucket, value FROM ranked
      UNION ALL
      SELECT CASE WHEN i.id IS NULL OR i.quantity<0 OR i."inventoryValue" IS NULL OR i."inventoryValue"<0 OR (i.quantity=0 AND i."inventoryValue"<>0) THEN 'UNKNOWN' ELSE 'ZERO' END, 0::numeric
      FROM "Product" p LEFT JOIN "Inventory" i ON i."productId"=p.id AND i."storeId"=p."storeId"
      WHERE p."storeId"=${storeId} AND p.active AND NOT EXISTS (SELECT 1 FROM eligible e WHERE e.id=p.id)
    )
    SELECT bucket, COUNT(*)::int AS products, SUM(value) AS value FROM classified GROUP BY bucket ORDER BY bucket
  `;
}


// Recorded sales variability, not stock-adjusted demand. Missing days count as zero.
export async function getCapitalDemandMatrix(storeId: string, now = new Date()) {
  const day = istanbulDateKey(now);
  const to = istanbulDayStart(day);
  const from = istanbulDayStart(addCalendarDays(day, -60));
  return prisma.$queryRaw<{ abc: string; xyz: string; products: number; value: Prisma.Decimal; excess: Prisma.Decimal; idle: Prisma.Decimal }[]>`
    WITH eligible AS (
      SELECT p.id, p."createdAt", p.unit, i.quantity, i."inventoryValue" AS value
      FROM "Product" p JOIN "Inventory" i ON i."productId"=p.id AND i."storeId"=p."storeId"
      WHERE p."storeId"=${storeId} AND p.active AND i.quantity>0 AND i."inventoryValue">0
    ), ranked AS (
      SELECT *, SUM(value) OVER () AS total,
        COALESCE(SUM(value) OVER (ORDER BY value DESC,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS prior
      FROM eligible
    ), daily AS (
      SELECT e.id, ((s."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul')::date AS day,
        SUM(si.quantity) AS qty, BOOL_OR(si.unit<>e.unit OR si.quantity<=0) AS invalid
      FROM "Sale" s JOIN "SaleItem" si ON si."saleId"=s.id JOIN eligible e ON e.id=si."productId"
      WHERE s."storeId"=${storeId} AND s.status<>'VOIDED' AND s."createdAt">=${from} AND s."createdAt"<${to}
      GROUP BY e.id, day
    ), returned AS (
      SELECT DISTINCT e.id FROM "SaleReturn" r
      JOIN "SaleReturnItem" ri ON ri."returnId"=r.id
      JOIN "SaleItem" si ON si.id=ri."saleItemId" AND si."saleId"=r."saleId"
      JOIN eligible e ON e.id=si."productId"
      WHERE r."storeId"=${storeId} AND r."createdAt">=${from} AND r."createdAt"<${to}
    ), stats AS (
      SELECT id, SUM(qty) AS sold, SUM(qty*qty) AS squares, BOOL_OR(invalid) AS invalid FROM daily GROUP BY id
    ), metrics AS (
      SELECT r.*, COALESCE(s.sold,0) AS sold,
        CASE WHEN r."createdAt">${from} OR ret.id IS NOT NULL OR COALESCE(s.invalid,false) THEN NULL
          WHEN s.sold>0 THEN SQRT(GREATEST(0,s.squares/60-(s.sold/60)^2))/(s.sold/60)
          ELSE NULL END AS cv,
        r."createdAt"<=${from} AND ret.id IS NULL AND NOT COALESCE(s.invalid,false) AS usable
      FROM ranked r LEFT JOIN stats s ON s.id=r.id LEFT JOIN returned ret ON ret.id=r.id
    ), classified AS (
      SELECT CASE WHEN prior<total*0.8 THEN 'A' WHEN prior<total*0.95 THEN 'B' ELSE 'C' END AS abc,
        CASE WHEN cv IS NULL THEN 'UNKNOWN' WHEN cv<=0.5 THEN 'X' WHEN cv<=1 THEN 'Y' ELSE 'Z' END AS xyz,
        value, CASE WHEN usable AND sold>0 THEN value*GREATEST(0,quantity-sold)/quantity ELSE 0 END AS excess,
        CASE WHEN usable AND sold=0 THEN value ELSE 0 END AS idle
      FROM metrics
    )
    SELECT abc,xyz,COUNT(*)::int AS products,SUM(value) AS value,
      ROUND(SUM(excess),2) AS excess,SUM(idle) AS idle
    FROM classified GROUP BY abc,xyz ORDER BY abc,xyz
  `;
}
