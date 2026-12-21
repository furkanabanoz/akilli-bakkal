import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { getFinancialSalesTotals } from "@/lib/accounting/report-totals";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";
import { basketAssociations } from "./associations";

export async function getBasketOpportunities(storeId: string, now: Date) {
  const range = assistantPeriod("30", now);
  const recent = await prisma.sale.findMany({
    where: { storeId, status: "COMPLETED", createdAt: { gte: range.from, lt: range.to }, returns: { none: {} } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 500,
    select: { items: { where: { product: { storeId } }, orderBy: { id: "asc" }, take: 21, select: { productId: true, productName: true } } },
  });
  const sample = recent.filter(sale => sale.items.length > 0 && sale.items.length <= 20);
  const names = new Map(sample.flatMap(sale => sale.items.map(item => [item.productId, item.productName] as const)));
  return { sampleSize: sample.length, names, pairs: basketAssociations(sample.map(sale => sale.items.map(item => item.productId))) };
}

export async function compareCompletedSales(period: "7" | "30", storeId: string, now: Date) {
  const range = assistantPeriod(period, now);
  const previousStart = new Date(+range.from - (+range.to - +range.from));
  const [current, previous] = await prisma.$transaction(async tx => [
    await getFinancialSalesTotals(tx, storeId, range.from, range.to),
    await getFinancialSalesTotals(tx, storeId, previousStart, range.from),
  ], { isolationLevel: "RepeatableRead" });
  return {
    current: current.netSales,
    previous: previous.netSales,
    change: previous.netSales.gt(0) ? current.netSales.minus(previous.netSales).div(previous.netSales).mul(100) : null,
  };
}

export async function getSalesByPayment(storeId: string, from: Date, to: Date) {
  return prisma.$queryRaw<{ method: string; total: Prisma.Decimal }[]>`
    WITH sales AS (
      SELECT s.id, s."paymentMethod", s.total FROM "Sale" s
      WHERE s."storeId" = ${storeId} AND s."createdAt" >= ${from} AND s."createdAt" < ${to}
    ), refunds AS (
      SELECT r.id, r.method, r.total FROM "SaleReturn" r
      WHERE r."storeId" = ${storeId} AND r."createdAt" >= ${from} AND r."createdAt" < ${to}
    ), paid AS (
      SELECT p.method, p.amount FROM sales s JOIN "SalePayment" p ON p."saleId" = s.id AND p."storeId" = ${storeId}
      UNION ALL
      SELECT s."paymentMethod", s.total FROM sales s
      WHERE NOT EXISTS (SELECT 1 FROM "SalePayment" p WHERE p."saleId" = s.id AND p."storeId" = ${storeId})
      UNION ALL
      SELECT p.method, -p.amount FROM refunds r JOIN "SaleReturnPayment" p ON p."saleReturnId" = r.id AND p."storeId" = ${storeId}
      UNION ALL
      SELECT r.method, -r.total FROM refunds r
      WHERE NOT EXISTS (SELECT 1 FROM "SaleReturnPayment" p WHERE p."saleReturnId" = r.id AND p."storeId" = ${storeId})
    )
    SELECT method::text, SUM(amount) AS total FROM paid GROUP BY method ORDER BY method
  `;
}
