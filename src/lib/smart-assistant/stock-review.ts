import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getInventoryInsights } from "@/lib/inventory-insights-query";

export async function reviewUnneededPurchases(storeId: string, now: Date) {
  const candidates = await prisma.$queryRaw<{ id: string; ratio: Prisma.Decimal }[]>`
    SELECT p.id, i.quantity / p."minStock" AS ratio
    FROM "Product" p JOIN "Inventory" i ON i."productId"=p.id AND i."storeId"=p."storeId"
    WHERE p."storeId"=${storeId} AND p.active AND p."minStock">0 AND i.quantity >= 3*p."minStock"
    ORDER BY ratio DESC,p.id LIMIT 12
  `;
  if (!candidates.length) return [];
  const { rows } = await getInventoryInsights(prisma, storeId, { page: 1, productIds: candidates.map(row => row.id) }, now);
  const byId = new Map(rows.map(row => [row.product.id, row]));
  return candidates.flatMap(candidate => {
    const row = byId.get(candidate.id);
    return row ? [{ ...row, ratio: candidate.ratio }] : [];
  });
}
