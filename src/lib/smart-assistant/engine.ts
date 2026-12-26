import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { getFinancialSalesTotals } from "@/lib/accounting/report-totals";
import { getDashboardStock } from "@/lib/dashboard-stock";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";
import { getExpenseAnomaly, getOpenCashEstimate, getOperatingLiquidity, getTradeExposure, reviewOverdueCustomers } from "./finance";
import { reviewSupplierObligations } from "./supplier-due";
import { operationalRecommendations } from "./operational-recommendations";
import { evidenceToken, financialRecommendations, prioritizeRecommendations, type Recommendation } from "./recommendations";
import { formatTL } from "./money";
import { addCalendarDays, istanbulDateKey } from "./time";
import Decimal from "decimal.js";

export async function getAssistantOverview(storeId: string, period: string | undefined, now = new Date(), client?: Prisma.TransactionClient, supplierDetails = false) {
  const range = assistantPeriod(period, now);
  const read = async (tx: Prisma.TransactionClient) => {
      const stock = await getDashboardStock(storeId, 24, tx);
      const sales = await getFinancialSalesTotals(tx, storeId, range.from, range.to);
      const [metrics] = await tx.$queryRaw<{
        transactions: number; expenses: Prisma.Decimal | null; lateOrders: number;
        cashDifferences: number; cashClosures: number; cashEvidence: string | null;
        creditCount: number; overage: Prisma.Decimal;
      }[]>`
        SELECT sales.count AS transactions, expenses.total AS expenses, orders.count AS "lateOrders",
          cash."cashDifferences", cash."cashClosures", cash."cashEvidence", credit.count AS "creditCount", credit.overage
        FROM (
          SELECT COUNT(*)::int AS count FROM "Sale" WHERE "storeId"=${storeId} AND status<>'VOIDED'
            AND "createdAt">=${range.from} AND "createdAt"<${range.to}
        ) sales CROSS JOIN (
          SELECT SUM(amount) AS total FROM "Expense" WHERE "storeId"=${storeId}
            AND "createdAt">=${range.from} AND "createdAt"<${range.to}
        ) expenses CROSS JOIN (
          SELECT COUNT(*)::int AS count FROM "ProcurementOrder" WHERE "storeId"=${storeId}
            AND status IN ('APPROVED','PARTIAL') AND "expectedAt"<${assistantPeriod("today", now).from}
        ) orders CROSS JOIN (
          SELECT COUNT(*) FILTER (WHERE difference<>0)::int AS "cashDifferences", COUNT(difference)::int AS "cashClosures",
            STRING_AGG(id||':'||difference::text, ',' ORDER BY id) FILTER (WHERE difference<>0) AS "cashEvidence"
          FROM "CashSession" WHERE "storeId"=${storeId} AND "closedAt">=${range.from} AND "closedAt"<${range.to}
        ) cash CROSS JOIN (
          SELECT COUNT(*)::int AS count, COALESCE(SUM(balance-"creditLimit"),0) AS overage
          FROM "Customer" WHERE "storeId"=${storeId} AND active AND balance>0 AND balance>"creditLimit"
        ) credit
      `;
      const suppliers = await reviewSupplierObligations(storeId, now, supplierDetails, tx);
      const { results: overdueCustomers } = await reviewOverdueCustomers(storeId, now, tx, "overdue");
      const anomaly = await getExpenseAnomaly(storeId, now, tx);
      const { creditCount, overage, ...totals } = metrics;
      return { stock, sales, ...totals, suppliers, overdueCustomers, anomaly, credit: { count: creditCount, overage }, range, calculatedAt: now };
  };
  return client ? read(client) : prisma.$transaction(read, { isolationLevel: "RepeatableRead", timeout: 30000 });
}

export async function getDailyBrief(storeId: string, now: Date, client?: Prisma.TransactionClient) {
  const today = assistantPeriod("today", now);
  const dayMs = 86_400_000;
  const read = async (tx: Prisma.TransactionClient) => ({
    daily: await getFinancialSalesTotals(tx, storeId, today.from, today.to),
    previous: await getFinancialSalesTotals(tx, storeId, new Date(+today.from - dayMs), new Date(+today.to - dayMs)),
    baskets: await tx.sale.aggregate({
      where: { storeId, status: { not: "VOIDED" }, createdAt: { gte: today.from, lt: today.to } },
      _count: true, _avg: { total: true },
    }),
  });
  return client ? read(client) : prisma.$transaction(read, { isolationLevel: "RepeatableRead" });
}

export async function getAssistantSnapshot(
  storeId: string, period: string, now: Date,
  options: { supplierDetails: boolean; detailedLiquidity: boolean; receivables: boolean },
) {
  return prisma.$transaction(async tx => {
    const data = await getAssistantOverview(storeId, period, now, tx, options.supplierDetails);
    const brief = await getDailyBrief(storeId, now, tx);
    const trade = await getTradeExposure(storeId, tx);
    const cash = await getOpenCashEstimate(storeId, tx);
    const liquidity = await getOperatingLiquidity(storeId, now, cash?.toString() ?? null, options.detailedLiquidity,
      options.supplierDetails, { payables: data.suppliers, receivables: options.receivables, client: tx });
    return { data, brief, trade, cash, liquidity };
  }, { isolationLevel: "RepeatableRead", timeout: 30000 });
}

export function overviewRecommendations(data: Awaited<ReturnType<typeof getAssistantOverview>>) {
  const recommendations: Recommendation[] = [];
  if (data.overdueCustomers.length) {
    const total = data.overdueCustomers.reduce((sum, account) => sum.plus(account.overdue), new Decimal(0));
    const evidence = data.overdueCustomers.map(account => [account.id, account.overdue.toString()]).sort();
    recommendations.push({
      id: "customer:overdue", evidence: evidenceToken(JSON.stringify(evidence)), label: "Gecikmiş müşteri alacaklarını inceleyin",
      reason: `${data.overdueCustomers.length} hesabın belgeye bağlı gecikmiş bakiyesi var.`,
      category: "Tahsilat", priority: 4, method: "Bağlı iade ve tahsilatların ardından kalan belgeli vade; tahsilat garantisi değildir.",
      destination: "/smart-assistant?ageing=review#parties", impact: `${formatTL(total)} belgeli gecikme`,
    });
  }
  const horizon = addCalendarDays(istanbulDateKey(data.calculatedAt), 7);
  const upcoming = data.suppliers.accounts.filter(account => account.consistent).flatMap(account =>
    account.schedule.filter(item => item.date <= horizon).map(item => [account.supplierId, item.date, item.amount]));
  if (upcoming.length) {
    const total = upcoming.reduce((sum, [, , amount]) => sum.plus(amount), new Decimal(0));
    recommendations.push({
      id: "supplier:upcoming", evidence: evidenceToken(JSON.stringify(upcoming.sort())), label: "Yaklaşan tedarikçi ödemelerini planlayın",
      reason: "Bugün ve gelecek yedi gün içinde belgeli ödeme var.",
      category: "Finans", priority: 3, method: "Yalnızca cari ile uzlaşan vadeler; gecikmiş ve vadesiz borçlar ayrı ele alınır.",
      destination: "/smart-assistant?liquidity=review#finance", impact: `${formatTL(total)} yaklaşan ödeme`,
    });
  }
  if (data.credit?.count) recommendations.push({
    id: "customer:credit-limit", evidence: evidenceToken(data.credit.count, data.credit.overage.toString()),
    label: "Veresiye limitini aşan hesapları inceleyin",
    reason: `${data.credit.count} aktif müşterinin pozitif bakiyesi tanımlı limitini aşıyor.`,
    category: "Tahsilat", priority: 3, method: "Mevcut müşteri bakiyesi ile tanımlı limitin farkı; gecikmiş alacak değildir.",
    destination: "/smart-assistant?portfolio=review#parties", impact: `${formatTL(data.credit.overage)} limit aşımı`,
  });
  const uncertain = data.suppliers.accounts.filter(account => !account.consistent);
  if (uncertain.length) recommendations.push({
    id: "supplier:reconcile", evidence: evidenceToken(JSON.stringify(uncertain.map(row => row.supplierId).sort())),
    label: "Tedarikçi bakiyelerini belgelerle uzlaştırın",
    reason: `${uncertain.length} tedarikçi hesabı belge hareketleri ile tam uzlaşmadı.`,
    category: "Finans", priority: 2, method: "Pozitif bakiyeli hesaplarda bağlantı ve bakiye tutarlılığı kontrolü.",
    destination: "/smart-assistant?obligations=review#parties",
  });
  const operational = operationalRecommendations(data);
  const thresholdCoveredByEmptyStock = operational.some(item => item.id === "stock:empty")
    && data.stock.lowStock.length === data.stock.lowStockCount
    && data.stock.lowStock.every(item => Number(item.quantity) <= 0);
  if (data.stock.lowStockCount && !thresholdCoveredByEmptyStock) recommendations.push({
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
    id: "cash:count-difference", evidence: evidenceToken("cash", data.cashEvidence ?? ""), label: "Kasa kapanışlarını inceleyin",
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
  recommendations.push(...operational);
  return prioritizeRecommendations(recommendations);
}
