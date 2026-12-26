import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export type ProductProfit = {
  id: string;
  name: string;
  category: string;
  categoryId: string | null;
  unknownCostCount: number;
  marginPercent: Prisma.Decimal | null;
  revenue: Prisma.Decimal;
  grossProfit: Prisma.Decimal | null;
  salesQuantity: Prisma.Decimal;
  salesNet: Prisma.Decimal;
  salesCost: Prisma.Decimal;
  returnProfit: Prisma.Decimal;
  salesUnit: string | null;
};

export async function getProductProfitability(
  storeId: string,
  from: Date,
  to: Date,
  ranking: "review" | "profit" | "all" = "all",
  scope?: { productId: string } | { categoryId: string },
  tx: Prisma.TransactionClient = prisma,
) {
  if (!Number.isFinite(+from) || !Number.isFinite(+to) || +from >= +to) {
    throw new Error("INVALID_PROFITABILITY_PERIOD");
  }
  const scopeFilter = !scope ? Prisma.empty : "productId" in scope
    ? Prisma.sql`AND i."productId" = ${scope.productId}`
    : Prisma.sql`AND EXISTS (SELECT 1 FROM "Product" scoped
        WHERE scoped.id = i."productId" AND scoped."storeId" = ${storeId}
          AND scoped."categoryId" = ${scope.categoryId})`;
  return tx.$queryRaw<ProductProfit[]>`
    WITH activity AS (
      SELECT i."productId", i."lineTotal" * 100 / (100 + i."vatRate") AS net,
             CASE WHEN COALESCE(i."costAmount", i."unitCost" * i.quantity) >= 0
               THEN COALESCE(i."costAmount", i."unitCost" * i.quantity)
             END AS cost, i.quantity, i.unit::text AS unit, false AS returned
      FROM "Sale" s JOIN "SaleItem" i ON i."saleId" = s.id
      WHERE s."storeId" = ${storeId} AND s."createdAt" >= ${from} AND s."createdAt" < ${to}
      ${scopeFilter}
      UNION ALL
      SELECT i."productId", -ri."lineTotal" * 100 / (100 + i."vatRate"),
             CASE WHEN COALESCE(ri."costAmount", i."costAmount" * ri.quantity / NULLIF(i.quantity,0), i."unitCost" * ri.quantity) >= 0
               THEN -COALESCE(ri."costAmount", i."costAmount" * ri.quantity / NULLIF(i.quantity,0), i."unitCost" * ri.quantity)
             END, ri.quantity, i.unit::text, true
      FROM "SaleReturn" r
      JOIN "Sale" s ON s.id = r."saleId" AND s."storeId" = r."storeId"
      JOIN "SaleReturnItem" ri ON ri."returnId" = r.id
      JOIN "SaleItem" i ON i.id = ri."saleItemId" AND i."saleId" = s.id
      WHERE r."storeId" = ${storeId} AND r."createdAt" >= ${from} AND r."createdAt" < ${to}
      ${scopeFilter}
    ), margin AS (
      SELECT p.id, p.name, p."categoryId",
             COALESCE(c.name, 'Kategorisiz') AS category,
             COUNT(*) FILTER (WHERE a.cost IS NULL)::int AS "unknownCostCount",
             ROUND(SUM(a.net), 2) AS revenue,
             COALESCE(SUM(a.quantity) FILTER (WHERE NOT a.returned),0) AS "salesQuantity",
             COALESCE(SUM(a.net) FILTER (WHERE NOT a.returned),0) AS "salesNet",
             COALESCE(SUM(a.cost) FILTER (WHERE NOT a.returned),0) AS "salesCost",
             COALESCE(SUM(a.net-a.cost) FILTER (WHERE a.returned),0) AS "returnProfit",
             CASE WHEN COUNT(DISTINCT a.unit) FILTER (WHERE NOT a.returned)=1
               THEN MIN(a.unit) FILTER (WHERE NOT a.returned) END AS "salesUnit",
             CASE WHEN BOOL_AND(a.cost IS NOT NULL) THEN ROUND(SUM(a.net - a.cost), 2) END AS "grossProfit"
      FROM activity a JOIN "Product" p ON p.id = a."productId" AND p."storeId" = ${storeId}
      LEFT JOIN "Category" c ON c.id = p."categoryId"
        AND c."storeId" = p."storeId"
      GROUP BY p.id, p.name, p."categoryId", c.name
    )
    SELECT *,
      CASE WHEN revenue > 0 AND "grossProfit" IS NOT NULL
        THEN ROUND("grossProfit" * 100 / revenue, 4)
      END AS "marginPercent"
    FROM margin
    WHERE ${ranking === "profit"
      ? Prisma.sql`"grossProfit" > 0 AND revenue > 0`
      : ranking === "review"
        ? Prisma.sql`("grossProfit" IS NULL OR "grossProfit" < 0
          OR (revenue > 0 AND "grossProfit" < revenue * 0.1))`
        : Prisma.sql`TRUE`}
    ORDER BY ${ranking === "profit"
      ? Prisma.sql`"grossProfit" DESC, id`
      : ranking === "review"
        ? Prisma.sql`CASE WHEN "grossProfit" < 0 THEN 0
            WHEN "grossProfit" IS NULL THEN 1 ELSE 2 END,
          CASE WHEN revenue > 0 THEN "grossProfit" / revenue END ASC NULLS LAST, id`
        : Prisma.sql`revenue DESC, id`}
    ${ranking === "all" ? Prisma.empty : Prisma.sql`LIMIT 15`}
  `;
}

export async function getProductMarginReview(
  storeId: string,
  from: Date,
  to: Date,
  ranking: "review" | "profit" = "review",
) {
  return getProductProfitability(storeId, from, to, ranking);
}

export function summarizeCategoryProfitability(
  products: ProductProfit[],
) {
  const groups = new Map<string, {
    name: string;
    revenue: Prisma.Decimal;
    knownProfit: Prisma.Decimal;
    unknownCostCount: number;
  }>();

  for (const product of products) {
    const key = product.categoryId ?? "";
    const group = groups.get(key) ?? {
      name: product.category,
      revenue: new Prisma.Decimal(0),
      knownProfit: new Prisma.Decimal(0),
      unknownCostCount: 0,
    };
    group.revenue = group.revenue.plus(product.revenue);
    group.unknownCostCount += product.unknownCostCount;
    if (product.grossProfit !== null) {
      group.knownProfit = group.knownProfit.plus(product.grossProfit);
    }
    groups.set(key, group);
  }

  return [...groups].map(([id, group]) => ({
    id,
    name: group.name,
    revenue: group.revenue,
    grossProfit: group.unknownCostCount
      ? null : group.knownProfit,
    unknownCostCount: group.unknownCostCount,
    marginPercent: !group.unknownCostCount && group.revenue.gt(0)
      ? group.knownProfit.div(group.revenue).mul(100)
      : null,
  })).sort((a, b) => b.revenue.cmp(a.revenue));
}
