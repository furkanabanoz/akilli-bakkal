import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type Result = { period: string; revenue: Prisma.Decimal; profit: Prisma.Decimal | null };

export async function reviewCompletedCampaigns(storeId: string, now: Date) {
  const campaigns = await prisma.campaign.findMany({
    where: { storeId, endsAt: { lte: now, gte: new Date(+now - 90 * 86400000) },
      OR: [{ product: { storeId } }, { category: { storeId } }] },
    select: { id: true, name: true, startsAt: true, endsAt: true, productId: true, categoryId: true },
    orderBy: [{ endsAt: "desc" }, { id: "desc" }], take: 3,
  });
  return Promise.all(campaigns.map(async campaign => {
    const duration = +campaign.endsAt - +campaign.startsAt;
    if (duration <= 0 || duration > 30 * 86400000) return { ...campaign, performance: null };
    const previous = new Date(+campaign.startsAt - duration);
    const scope = campaign.productId ? Prisma.sql`p.id=${campaign.productId}` : Prisma.sql`p."categoryId"=${campaign.categoryId}`;
    const rows = await prisma.$queryRaw<Result[]>`
      WITH events AS (
        SELECT s."createdAt" AS at, i."lineTotal"*100/(100+i."vatRate") AS net,
          CASE
            WHEN COALESCE(i."costAmount", i."unitCost"*i.quantity) >= 0
            THEN COALESCE(i."costAmount", i."unitCost"*i.quantity)
            ELSE NULL
          END AS cost
        FROM "Sale" s JOIN "SaleItem" i ON i."saleId"=s.id
        JOIN "Product" p ON p.id=i."productId" AND p."storeId"=s."storeId"
        WHERE s."storeId"=${storeId} AND ${scope}
          AND s."createdAt">=${previous} AND s."createdAt"<${campaign.endsAt}
        UNION ALL
        SELECT r."createdAt", -ri."lineTotal"*100/(100+i."vatRate"),
          CASE
            WHEN COALESCE(ri."costAmount",i."costAmount"*ri.quantity/NULLIF(i.quantity,0),i."unitCost"*ri.quantity) >= 0
            THEN -COALESCE(ri."costAmount",i."costAmount"*ri.quantity/NULLIF(i.quantity,0),i."unitCost"*ri.quantity)
            ELSE NULL
          END
        FROM "SaleReturn" r JOIN "SaleReturnItem" ri ON ri."returnId"=r.id
        JOIN "Sale" original ON original.id=r."saleId" AND original."storeId"=r."storeId"
        JOIN "SaleItem" i ON i.id=ri."saleItemId" AND i."saleId"=r."saleId"
        JOIN "Product" p ON p.id=i."productId" AND p."storeId"=r."storeId"
        WHERE r."storeId"=${storeId} AND ${scope}
          AND r."createdAt">=${previous} AND r."createdAt"<${campaign.endsAt}
      )
      SELECT CASE WHEN at<${campaign.startsAt} THEN 'before' ELSE 'during' END AS period,
        ROUND(SUM(net),2) AS revenue, CASE WHEN BOOL_AND(cost IS NOT NULL) THEN ROUND(SUM(net-cost),2) END AS profit
      FROM events GROUP BY 1
    `;
    return { ...campaign, performance: rows };
  }));
}
