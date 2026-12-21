import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type ProductProfit = {
  id: string;
  name: string;
  revenue: Prisma.Decimal;
  grossProfit: Prisma.Decimal | null;
};

export async function getProductMarginReview(storeId: string, from: Date, to: Date, ranking: "review" | "profit" = "review") {
  return prisma.$queryRaw<ProductProfit[]>`
    WITH activity AS (
      SELECT i."productId", i."lineTotal" * 100 / (100 + i."vatRate") AS net,
             COALESCE(i."costAmount", i."unitCost" * i.quantity) AS cost
      FROM "Sale" s JOIN "SaleItem" i ON i."saleId" = s.id
      WHERE s."storeId" = ${storeId} AND s."createdAt" >= ${from} AND s."createdAt" < ${to}
      UNION ALL
      SELECT i."productId", -ri."lineTotal" * 100 / (100 + i."vatRate"),
             -COALESCE(ri."costAmount", i."costAmount" * ri.quantity / NULLIF(i.quantity,0), i."unitCost" * ri.quantity)
      FROM "SaleReturn" r
      JOIN "Sale" s ON s.id = r."saleId" AND s."storeId" = r."storeId"
      JOIN "SaleReturnItem" ri ON ri."returnId" = r.id
      JOIN "SaleItem" i ON i.id = ri."saleItemId" AND i."saleId" = s.id
      WHERE r."storeId" = ${storeId} AND r."createdAt" >= ${from} AND r."createdAt" < ${to}
    ), margin AS (
      SELECT p.id, p.name, ROUND(SUM(a.net), 2) AS revenue,
             CASE WHEN BOOL_AND(a.cost IS NOT NULL) THEN ROUND(SUM(a.net - a.cost), 2) END AS "grossProfit"
      FROM activity a JOIN "Product" p ON p.id = a."productId" AND p."storeId" = ${storeId}
      GROUP BY p.id, p.name
    )
    SELECT * FROM margin
    WHERE revenue > 0 AND ${ranking === "profit"
      ? Prisma.sql`"grossProfit" IS NOT NULL AND "grossProfit" > 0`
      : Prisma.sql`("grossProfit" IS NULL OR "grossProfit" < revenue * 0.1)`}
    ORDER BY ${ranking === "profit"
      ? Prisma.sql`"grossProfit" DESC, id`
      : Prisma.sql`"grossProfit" / revenue ASC NULLS LAST, id`}
    LIMIT 15
  `;
}
