import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { getFinancialSalesTotals } from "@/lib/accounting/report-totals";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";
import { istanbulDateKey } from "./time";
import { basketAssociations } from "./associations";
import { detectDeviation } from "./anomalies";

type BasketSummary = { sampleSize: number; names: Map<string, string>; pairs: ReturnType<typeof basketAssociations> };
const basketCache = new Map<string, { revision: string; expiresAt: number; result: BasketSummary }>();

export async function getBasketOpportunities(storeId: string, now: Date) {
  const range = assistantPeriod("30", now);
  // Both allowed roles see exactly the same basket fields. The revision is read
  // on every request: additions, cancellations and any return change the eligible sample.
  const key = `${storeId}:manager-sales:${range.to.toISOString()}`;
  return prisma.$transaction(async tx => {
    const ids = await tx.sale.findMany({
      where: { storeId, status: "COMPLETED", createdAt: { gte: range.from, lt: range.to }, returns: { none: {} } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 500, select: { id: true },
    });
    const revision = JSON.stringify(ids.map(sale => sale.id));
    const cached = basketCache.get(key);
    if (cached?.revision === revision && cached.expiresAt > Date.now()) return cached.result;
    const recent = ids.length ? await tx.sale.findMany({
      where: { storeId, id: { in: ids.map(sale => sale.id) } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { items: { where: { product: { storeId } }, orderBy: { id: "asc" }, take: 21, select: { productId: true, productName: true } } },
    }) : [];
    const sample = recent.filter(sale => sale.items.length > 0 && sale.items.length <= 20);
    const names = new Map(sample.flatMap(sale => sale.items.map(item => [item.productId, item.productName] as const)));
    const result = { sampleSize: sample.length, names, pairs: basketAssociations(sample.map(sale => sale.items.map(item => item.productId))) };
    if (basketCache.size >= 24) basketCache.delete(basketCache.keys().next().value!);
    basketCache.set(key, { revision, expiresAt: Date.now() + 60_000, result });
    return result;
  }, { isolationLevel: "RepeatableRead" });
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

export async function reviewSalesActivity(storeId: string, from: Date, to: Date) {
  const [days, refunds] = await prisma.$transaction([
    prisma.$queryRaw<{ day: string; baskets: number; total: Prisma.Decimal; discounts: Prisma.Decimal }[]>`
      SELECT to_char("createdAt" + interval '3 hours', 'YYYY-MM-DD') AS day,
         COUNT(*)::int AS baskets, SUM(total) AS total, SUM("discountTotal") AS discounts
      FROM "Sale" WHERE "storeId"=${storeId} AND status <> 'VOIDED'
        AND "createdAt">=${from} AND "createdAt"<${to}
      GROUP BY 1 ORDER BY 1
    `,
    prisma.saleReturn.aggregate({
      where: { storeId, type: "RETURN", createdAt: { gte: from, lt: to } },
      _sum: { total: true }, _count: true,
    }),
  ], { isolationLevel: "RepeatableRead" });
  return { days, refunds };
}

export async function inspectSalesDeviation(storeId: string, now: Date) {
  const { to } = assistantPeriod("30", now);
  const comparisonDay = new Date(+to - 86_400_000);
  const { days } = await reviewSalesActivity(storeId, new Date(+to - 90 * 86_400_000), to);
  const weekday = (day: string) => new Date(day + "T00:00:00Z").getUTCDay();
  const key = istanbulDateKey(comparisonDay);
  const observed = days.find(day => day.day === key);
  return observed ? detectDeviation(days.filter(day => day.day !== key && weekday(day.day) === weekday(key))
    .map(day => day.total.toString()), observed.total.toString(), 8) : null;
}
