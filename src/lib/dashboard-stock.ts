import { prisma } from "./prisma";

type DashboardStock = {
  totalStock: string;
  lowStockCount: number;
  lowStock: {
    quantity: string;
    product: { id: string; name: string; minStock: string; category: { name: string } | null };
  }[];
};

export async function getDashboardStock(storeId: string) {
  const [summary] = await prisma.$queryRaw<DashboardStock[]>`
    WITH stock AS (
      SELECT p.id, p.name, p."minStock", p."categoryId", COALESCE(i.quantity, 0) AS quantity
      FROM "Product" p LEFT JOIN "Inventory" i ON i."productId" = p.id AND i."storeId" = p."storeId"
      WHERE p."storeId" = ${storeId} AND p.active
    ), low AS (
      SELECT * FROM stock WHERE quantity <= "minStock" ORDER BY quantity, id LIMIT 8
    )
    SELECT COALESCE(SUM(stock.quantity), 0)::text AS "totalStock",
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

export async function getDashboardStockCost(storeId: string) {
  const [summary] = await prisma.$queryRaw<{ value: string; estimated: number; invalid: number }[]>`
    SELECT COALESCE(SUM(COALESCE(i."inventoryValue", i.quantity * p."purchasePrice"))
      FILTER (WHERE i.id IS NOT NULL AND (i."inventoryValue" IS NULL) = (i."averageCost" IS NULL)), 0)::text AS value,
      COUNT(*) FILTER (WHERE i."inventoryValue" IS NULL AND i."averageCost" IS NULL AND i.quantity > 0)::int AS estimated,
      COUNT(*) FILTER (WHERE i.id IS NULL OR (i."inventoryValue" IS NULL) <> (i."averageCost" IS NULL))::int AS invalid
    FROM "Product" p LEFT JOIN "Inventory" i ON i."productId" = p.id AND i."storeId" = p."storeId"
    WHERE p."storeId" = ${storeId} AND p.active
  `;
  return summary;
}
