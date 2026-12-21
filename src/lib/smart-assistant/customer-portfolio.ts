import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";

type CustomerActivity = {
  id: string;
  name: string;
  sales: number;
  net: Prisma.Decimal;
  averageBasket: Prisma.Decimal;
};

export async function reviewCustomerPortfolio(storeId: string, now: Date) {
  const { from, to } = assistantPeriod("30", now);
  const [balances, activity, collections] = await prisma.$transaction([
    prisma.customer.findMany({
      where: { storeId, balance: { gt: 0 } },
      select: { id: true, name: true, balance: true },
      orderBy: [{ balance: "desc" }, { id: "asc" }], take: 10,
    }),
    prisma.$queryRaw<CustomerActivity[]>`
      WITH originals AS (
        SELECT "customerId" AS id, COUNT(*)::int AS sales, SUM(total) AS amount
        FROM "Sale" WHERE "storeId"=${storeId} AND "customerId" IS NOT NULL AND status<>'VOIDED'
          AND "createdAt">=${from} AND "createdAt"<${to}
        GROUP BY 1
      ), refunds AS (
        SELECT s."customerId" AS id, SUM(sr.total) AS amount
        FROM "SaleReturn" sr JOIN "Sale" s ON s.id=sr."saleId" AND s."storeId"=sr."storeId"
        WHERE sr."storeId"=${storeId} AND sr.type='RETURN' AND s.status<>'VOIDED' AND s."customerId" IS NOT NULL
          AND sr."createdAt">=${from} AND sr."createdAt"<${to}
        GROUP BY 1
      )
      SELECT c.id,c.name,o.sales,o.amount-COALESCE(r.amount,0) AS net,
             ROUND(o.amount/o.sales,2) AS "averageBasket"
      FROM originals o JOIN "Customer" c ON c.id=o.id AND c."storeId"=${storeId}
      LEFT JOIN refunds r ON r.id=c.id ORDER BY net DESC,c.id LIMIT 10
    `,
    prisma.customerLedgerEntry.aggregate({
      where: { storeId, type: "PAYMENT", amount: { lt: 0 }, createdAt: { gte: from, lt: to } },
      _sum: { amount: true }, _count: true,
    }),
  ], { isolationLevel: "RepeatableRead" });
  return { balances, activity, collections: { total: collections._sum.amount?.abs() ?? null, count: collections._count } };
}
