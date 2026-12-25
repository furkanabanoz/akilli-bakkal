import "server-only";

import { getFinancialSalesTotals } from "@/lib/accounting/report-totals";
import { getDashboardStock } from "@/lib/dashboard-stock";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";
import { getExpenseAnomaly } from "./finance";
import { reviewSupplierObligations } from "./supplier-due";
import { operationalRecommendations } from "./operational-recommendations";
import { evidenceToken, financialRecommendations, prioritizeRecommendations, type Recommendation } from "./recommendations";

export async function getAssistantOverview(storeId: string, period: string | undefined, now = new Date()) {
  const range = assistantPeriod(period, now);
  const dates = { gte: range.from, lt: range.to };
  const [stock, financial, suppliers, anomaly] = await Promise.all([
    getDashboardStock(storeId),
    prisma.$transaction(async (tx) => {
      const sales = await getFinancialSalesTotals(tx, storeId, range.from, range.to);
      const transactions = await tx.sale.count({ where: { storeId, status: { not: "VOIDED" }, createdAt: dates } });
      const expenses = await tx.expense.aggregate({ where: { storeId, createdAt: dates }, _sum: { amount: true } });
      const lateOrders = await tx.procurementOrder.count({
        where: { storeId, expectedAt: { lt: assistantPeriod("today", now).from }, status: { in: ["APPROVED", "PARTIAL"] } },
      });
      const [{ cashDifferences, cashClosures }] = await tx.$queryRaw<{ cashDifferences: number; cashClosures: number }[]>`
        SELECT COUNT(*) FILTER (WHERE difference<>0)::int AS "cashDifferences",
               COUNT(difference)::int AS "cashClosures"
        FROM "CashSession"
        WHERE "storeId"=${storeId} AND "closedAt">=${range.from} AND "closedAt"<${range.to}
      `;
      return { sales, transactions, expenses: expenses._sum.amount, lateOrders, cashDifferences, cashClosures };
    }, { isolationLevel: "RepeatableRead" }),
    reviewSupplierObligations(storeId, now, false),
    getExpenseAnomaly(storeId, now),
  ]);
  return { stock, ...financial, suppliers, anomaly, range, calculatedAt: now };
}

export async function getDailyBrief(storeId: string, now: Date) {
  const today = assistantPeriod("today", now);
  const dayMs = 86_400_000;
  return prisma.$transaction(async tx => ({
    daily: await getFinancialSalesTotals(tx, storeId, today.from, today.to),
    previous: await getFinancialSalesTotals(tx, storeId, new Date(+today.from - dayMs), new Date(+today.to - dayMs)),
    baskets: await tx.sale.aggregate({
      where: { storeId, status: { not: "VOIDED" }, createdAt: { gte: today.from, lt: today.to } },
      _count: true, _avg: { total: true },
    }),
  }), { isolationLevel: "RepeatableRead" });
}

export function overviewRecommendations(data: Awaited<ReturnType<typeof getAssistantOverview>>) {
  const recommendations: Recommendation[] = [];
  if (data.stock.lowStockCount) recommendations.push({
    id: "stock:threshold", evidence: evidenceToken("stock", data.stock.lowStockCount, JSON.stringify(data.stock.lowStock.map(row => [row.product.id, row.quantity, row.product.minStock]).sort())), label: "Stok seviyelerini kontrol edin",
    reason: `${data.stock.lowStockCount} aktif ürün kayıtlı minimum seviyesinde veya altında.`,
    category: "Stok", priority: 2, method: "Aktif ürünlerin kayıtlı stok miktarı, kendi minimum eşiği ile karşılaştırıldı.",
    destination: "/products/analysis",
  });
  if (data.lateOrders) recommendations.push({
    id: "purchase:late", evidence: data.lateOrders, label: "Beklenen teslimatları doğrulayın",
    reason: `${data.lateOrders} açık siparişin beklenen teslim tarihi geçti.`,
    category: "Satın alma", priority: 2, method: "Onaylanmış veya kısmen teslim alınmış siparişlerin teslim tarihi bugünden önce.",
    destination: "/purchases/orders",
  });
  if (data.cashDifferences) recommendations.push({
    id: "cash:count-difference", evidence: data.cashDifferences, label: "Kasa kapanışlarını inceleyin",
    reason: `Seçili dönemde ${data.cashDifferences} kasa kapanışı kayıtlı sayım farkı içeriyor.`,
    category: "Kasa", priority: 3, method: "Seçili dönemde farkı sıfır olmayan kayıtlı kasa kapanışları sayıldı.",
    destination: "/cash",
  });
  if (data.sales.unknownCostCount) recommendations.push({
    id: "profit:unknown-cost", evidence: data.sales.unknownCostCount, label: "Eksik maliyetleri inceleyin",
    reason: `${data.sales.unknownCostCount} geçmiş satış/iade satırında maliyet bilinmiyor; brüt kâr gösterilmiyor.`,
    category: "Kârlılık", priority: 1, method: "Muhasebe ve tarihsel maliyet kayıtlarından doğrulanamayan satırlar sayıldı.",
    destination: "/reports",
  });
  recommendations.push(...financialRecommendations({
    netRevenue: data.sales.netSales.toString(),
    grossProfit: data.sales.grossProfit.toString(),
    unknownCostCount: data.sales.unknownCostCount,
    expenses: data.expenses?.toString() ?? null,
  }));
  recommendations.push(...operationalRecommendations(data));
  return prioritizeRecommendations(recommendations);
}
