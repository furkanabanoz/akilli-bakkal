import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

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
