import { prisma } from "./prisma";
import type { Prisma } from "@/generated/prisma/client";

type DashboardStock = {
  activeProductCount: number;
  totalStock: string;
  lowStockCount: number;
  lowStock: {
    quantity: string;
    product: { id: string; name: string; minStock: string; category: { name: string } | null };
  }[];
};

export async function getDashboardStock(storeId: string, shortlist = 8, tx: Prisma.TransactionClient = prisma) {
  const [summary] = await tx.$queryRaw<DashboardStock[]>`
    WITH stock AS (
      SELECT p.id, p.name, p."minStock", p."categoryId", COALESCE(i.quantity, 0) AS quantity
      FROM "Product" p LEFT JOIN "Inventory" i ON i."productId" = p.id AND i."storeId" = p."storeId"
      WHERE p."storeId" = ${storeId} AND p.active
    ), low AS (
      SELECT * FROM stock WHERE quantity <= "minStock" ORDER BY quantity, id LIMIT ${shortlist}
    )
    SELECT COALESCE(SUM(stock.quantity), 0)::text AS "totalStock",
      COUNT(*)::int AS "activeProductCount",
      COUNT(*) FILTER (WHERE stock.quantity <= stock."minStock")::int AS "lowStockCount",
      (SELECT COALESCE(json_agg(json_build_object(
        'quantity', low.quantity::text,
        'product', json_build_object('id', low.id, 'name', low.name,
          'minStock', low."minStock"::text, 'category',
          CASE WHEN c.id IS NULL THEN NULL ELSE json_build_object('name', c.name) END)
      ) ORDER BY low.quantity, low.id), '[]'::json)
      FROM low LEFT JOIN "Category" c ON c.id = low."categoryId" AND c."storeId" = ${storeId}) AS "lowStock"
    FROM stock
  `;
  return summary;
}
