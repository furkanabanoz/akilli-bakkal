import "server-only";

import { getFinancialSalesTotals } from "@/lib/accounting/report-totals";
import { getDashboardStock } from "@/lib/dashboard-stock";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";

export async function getAssistantOverview(storeId: string, period: string | undefined, now = new Date()) {
  const range = assistantPeriod(period, now);
  const dates = { gte: range.from, lt: range.to };
  const [stock, financial] = await Promise.all([
    getDashboardStock(storeId),
    prisma.$transaction(async (tx) => {
      const sales = await getFinancialSalesTotals(tx, storeId, range.from, range.to);
      const transactions = await tx.sale.count({ where: { storeId, status: { not: "VOIDED" }, createdAt: dates } });
      const expenses = await tx.expense.aggregate({ where: { storeId, createdAt: dates }, _sum: { amount: true } });
      const lateOrders = await tx.procurementOrder.count({
        where: { storeId, expectedAt: { lt: assistantPeriod("today", now).from }, status: { in: ["APPROVED", "PARTIAL"] } },
      });
      const cashDifferences = await tx.cashSession.count({
        where: { storeId, closedAt: dates, difference: { not: 0 } },
      });
      return { sales, transactions, expenses: expenses._sum.amount, lateOrders, cashDifferences };
    }, { isolationLevel: "RepeatableRead" }),
  ]);
  return { stock, ...financial, range, calculatedAt: now };
}

export function overviewRecommendations(data: Awaited<ReturnType<typeof getAssistantOverview>>) {
  const recommendations = [];
  if (data.stock.lowStockCount) recommendations.push({
    id: "stock:threshold", evidence: data.stock.lowStockCount, label: "Stok seviyelerini kontrol edin",
    reason: `${data.stock.lowStockCount} aktif ürün kayıtlı minimum seviyesinde veya altında.`,
    destination: "/products/analysis",
  });
  if (data.lateOrders) recommendations.push({
    id: "purchase:late", evidence: data.lateOrders, label: "Beklenen teslimatları doğrulayın",
    reason: `${data.lateOrders} açık siparişin beklenen teslim tarihi geçti.`,
    destination: "/purchases/orders",
  });
  if (data.cashDifferences) recommendations.push({
    id: "cash:count-difference", evidence: data.cashDifferences, label: "Kasa kapanışlarını inceleyin",
    reason: `Seçili dönemde ${data.cashDifferences} kasa kapanışı kayıtlı sayım farkı içeriyor.`,
    destination: "/cash",
  });
  if (data.sales.unknownCostCount) recommendations.push({
    id: "profit:unknown-cost", evidence: data.sales.unknownCostCount, label: "Eksik maliyetleri inceleyin",
    reason: `${data.sales.unknownCostCount} geçmiş satış/iade satırında maliyet bilinmiyor; brüt kâr gösterilmiyor.`,
    destination: "/reports",
  });
  return recommendations;
}
