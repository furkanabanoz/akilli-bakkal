import "server-only";

import Decimal from "decimal.js";
import { getFinancialSalesTotals } from "@/lib/accounting/report-totals";
import { prisma } from "@/lib/prisma";
import { getDashboardStock } from "@/lib/dashboard-stock";
import { getSupplierPrices } from "@/lib/supplier-prices";
import { supplierPerformance } from "@/lib/supplier-performance";
import type { BusinessIntent } from "./business-question";
import { assistantPeriod } from "./conversation";
import { getAssistantSnapshot, getDailyBrief, overviewRecommendations } from "./engine";
import { getOpenCashEstimate, getOperatingLiquidity, reviewOverdueCustomers } from "./finance";
import { formatTL as tl } from "./money";
import { visibleRecommendations } from "./preferences";
import { getProductMarginReview, getProductProfitability } from "./profitability";
import { profitBridge } from "./profit-bridge";
import { getCapitalDemandMatrix, getIdleCapitalCandidates } from "./stock-capital";
import { reviewSupplierObligations } from "./supplier-due";
import { compareSupplierOptions, supplierComparisonPolicy } from "./supplier-comparison";
import { addCalendarDays, istanbulDateKey } from "./time";
import { getBasketOpportunities } from "./sales";
import { buildDecisionBrief, decisionScope, noUrgentDecision } from "./decision-brief";
import { getProactiveStockRisks } from "./proactive-stock";

type AnswerItem = { label: string; detail: string; href: string };
type EvidenceKind = "Kesin hesaplama" | "Tahmin" | "Varsayım" | "Eksik veri";

function answer(kind: EvidenceKind, summary: string, href: string, items: AnswerItem[] = []) {
  return { kind, summary, source: href, items };
}

export async function answerBusinessQuestion(
  intent: Exclude<BusinessIntent, "purchase-tomorrow">, storeId: string, userId: string, now: Date, reserve: Decimal | null, watchLead?: number,
) {
  switch (intent) {
    case "daily-brief": {
      const [brief, stock, payables] = await Promise.all([
        getDailyBrief(storeId, now), getDashboardStock(storeId), reviewSupplierObligations(storeId, now, false),
      ]);
      const end = addCalendarDays(istanbulDateKey(now), 7);
      const upcoming = payables.accounts.flatMap(row => row.schedule)
        .filter(row => row.date <= end).reduce((sum, row) => sum.plus(row.amount), new Decimal(0));
      const gross = brief.daily.unknownCostCount ? "maliyet eksik" : tl(brief.daily.grossProfit);
      return answer("Kesin hesaplama", `Bugünkü KDV hariç net satış ${tl(brief.daily.netSales)}; dün aynı saate kadar ${tl(brief.previous.netSales)}. Brüt kâr: ${gross}. ${brief.baskets._count} fiş; ortalama fiş (indirim sonrası, iadeden önce) ${tl(brief.baskets._avg.total)}. ${stock.lowStockCount} ürün minimum stokta veya altında. 7 gün içinde doğrulanan tedarikçi ödemesi ${tl(upcoming)}; belirsiz ve gecikmiş kayıtlar bu tutara dahil değil.`, "/smart-assistant#daily-summary");
    }
    case "profit-diagnosis": {
      const current = assistantPeriod("month", now);
      const previous = assistantPeriod("previous-month", now);
      const duration = Math.min(+previous.to - +previous.from, +current.to - +current.from);
      if (duration <= 0) return answer("Eksik veri", "Karşılaştırılabilecek tamamlanmış bir süre yok.", "/reports");
      const periods = [previous.from, current.from];
      const [before, after] = await prisma.$transaction(async tx => {
        const rows = [];
        for (const from of periods) {
          const to = new Date(+from + duration);
          const sales = await getFinancialSalesTotals(tx, storeId, from, to);
          const expense = await tx.expense.aggregate({ where: { storeId, createdAt: { gte: from, lt: to } }, _sum: { amount: true } });
          const products = sales.unknownCostCount ? [] : await getProductProfitability(storeId, from, to, "all", undefined, tx);
          rows.push({ ...sales, expense: expense._sum.amount ?? 0, products });
        }
        return rows;
      }, { isolationLevel: "RepeatableRead" });
      if (before.unknownCostCount || after.unknownCostCount) return answer("Eksik veri", "İki dönemden birinde tarihsel maliyet eksik; güvenilir brüt kâr farkı hesaplanamadı.", "/reports");
      const delta = new Decimal(after.grossProfit.minus(before.grossProfit).toString());
      const bridge = profitBridge(before.products, after.products, delta);
      return answer("Kesin hesaplama", `Bu ay ile geçen ayın eşit süreli başlangıcı kıyaslandı. Brüt kâr farkı ${tl(delta)}: hacim ve ürün karışımı ${tl(bridge.volume)}, fiyat ${tl(bridge.price)}, birim maliyet ${tl(bridge.cost)}, iade ve iptal ${tl(bridge.returns)}, satıra dağıtılamayan muhasebe/yuvarlama farkı ${tl(bridge.residual)}. Kayıtlı gider farkı ${tl(new Decimal(after.expense.toString()).minus(before.expense.toString()))}; giderler brüt kâra dahil değildir.`, "/smart-assistant?period=month&margin=review#profitability");
    }
    case "idle-capital": {
      const [rows, candidates] = await Promise.all([getCapitalDemandMatrix(storeId, now), getIdleCapitalCandidates(storeId, now)]);
      const idle = rows.reduce((total, row) => total.plus(row.idle.toString()), new Decimal(0));
      const excess = rows.reduce((total, row) => total.plus(row.excess.toString()), new Decimal(0));
      return answer(rows.length ? "Tahmin" : "Eksik veri", rows.length
        ? `Son 60 tamamlanmış gün ölçütüyle satışsız stok adayı ${tl(idle)}, 60 günlük tüketimi aşan stok adayı ${tl(excess)}. Tutarlar kayıtlı stok değeridir; gerçekleşecek satış geliri değildir. Yetersiz geçmişi olan ürünlere tahmin atanmadı.`
        : "Ölçülebilir stok değeri bulunamadı.", "/smart-assistant?capital=review#stock-intelligence",
        candidates.flatMap(row => row.productId && row.name ? [{
          label: row.name,
          detail: row.idle.gt(0) ? `Satışsız stok adayı · ${tl(row.idle)}` : `60 gün üzeri fazla stok adayı · ${tl(row.excess)}`,
          href: `/products/${encodeURIComponent(row.productId)}`,
        }] : []));
    }
    case "cash-risk": {
      const drawer = await getOpenCashEstimate(storeId);
      const liquidity = await getOperatingLiquidity(storeId, now, drawer?.toString() ?? null, true);
      const horizon = liquidity.horizons[2];
      if (liquidity.incomplete || horizon.stress === null) return answer("Eksik veri", "30 günlük nakit riski kesin değerlendirilemiyor: kasa/banka, doğrulanmış vadeler veya sabit gider bütçesi eksik.", "/smart-assistant?liquidity=review#finance");
      const threshold = reserve ?? new Decimal(0);
      return answer("Tahmin", `30 günlük tahsilatsız senaryoda kalan ${tl(horizon.stress)}; belgeli tahsilatlar gerçekleşirse ${tl(horizon.conservative)}. Karşılaştırılan rezerv ${tl(threshold)}${reserve === null ? " (varsayım: sıfır)" : ""}. Tahsilatsız senaryoda rezerv açığı ${tl(Decimal.max(0, threshold.minus(horizon.stress)))}. Yeni satışlar ve öngörülmeyen harcamalar dahil değil.`, "/smart-assistant?liquidity=review#finance");
    }
    case "collections": {
      const [review, balances] = await Promise.all([
        reviewOverdueCustomers(storeId, now),
        prisma.customer.findMany({ where: { storeId, balance: { gt: 0 } }, select: { id: true, name: true, active: true, balance: true, creditLimit: true } }),
      ]);
      const overdue = new Map(review.results.map(row => [row.id, row.overdue]));
      const items = balances.flatMap(row => {
        const late = new Decimal(overdue.get(row.id)?.toString() ?? 0);
        const over = row.active && row.creditLimit !== null ? Decimal.max(0, new Decimal(row.balance.toString()).minus(row.creditLimit.toString())) : new Decimal(0);
        const priority = Decimal.max(late, over);
        return priority.gt(0) ? [{ label: row.name, detail: `Belgeli gecikme ${tl(late)} · limit aşımı ${tl(over)}`, href: `/customers/${encodeURIComponent(row.id)}`, priority }] : [];
      }).sort((a, b) => b.priority.cmp(a.priority)).slice(0, 10).map(({ label, detail, href }) => ({ label, detail, href }));
      return answer(review.excluded ? "Eksik veri" : "Kesin hesaplama", `Belgeli gecikme ve tanımlı limit aşımına göre tahsilat öncelikleri. ${review.excluded} hesabın belge kapsamı yetersiz.`, "/smart-assistant?ageing=review#parties", items);
    }
    case "supplier-compare": {
      const stock = await getDashboardStock(storeId);
      const ids = stock.lowStock.slice(0, 8).map(row => row.product.id);
      const prices = ids.length ? await getSupplierPrices(storeId, ids, new Date(+now - 90 * 86400000), now) : [];
      const productNames = new Map(stock.lowStock.map(row => [row.product.id, row.product.name]));
      const supplierIds = [...new Set(prices.map(row => row.supplierId))];
      const orders = supplierIds.length ? await prisma.procurementOrder.findMany({
        where: {
          storeId, supplierId: { in: supplierIds }, status: "RECEIVED",
          approvedAt: { gte: new Date(+now - 90 * 86400000), lte: now },
          receipts: {
            some: {},
            none: { purchase: { OR: [{ storeId: { not: storeId } }, { createdAt: { gt: now } }] } },
          },
        },
        select: { supplierId: true, approvedAt: true, expectedAt: true, receipts: { select: { purchase: { select: { createdAt: true } } } } },
      }) : [];
      const performance = new Map(supplierIds.map(id => [id, supplierPerformance(orders.filter(row => row.supplierId === id))]));
      const compared = compareSupplierOptions(prices, performance);
      const hasSuggestion = compared.some(entry => entry.suggested);
      const { priceWeight, deliveryWeight, minDatedOrders } = supplierComparisonPolicy;
      const summary = compared.length
        ? `En fazla 8 kritik üründe son 90 günün kayıtlı KDV hariç alış fiyatları ve tedarikçinin tamamlanmış siparişleri incelendi. Dengeli aday puanı: %${priceWeight} fiyat, %${deliveryWeight} zamanında teslimat. Aynı üründe en az iki tedarikçinin ayrı ayrı ${minDatedOrders} tarihli teslimatı varsa aday gösterilir. Güncel teklif değildir; satın alma planını değiştirmez.`
        : "Kritik stok örnekleminde aynı ürün için birden çok karşılaştırılabilir alış fiyatı bulunamadı.";
      return answer(hasSuggestion ? "Varsayım" : compared.length ? "Kesin hesaplama" : "Eksik veri", summary, "/smart-assistant#inventory",
        compared.slice(0, 20).map(({ row, delivery, cost, saving, savingPercent, score, suggested }) => ({
          label: `${productNames.get(row.productId)} · ${row.supplierName}${suggested ? " · Dengeli aday" : ""}`,
          detail: `${tl(cost)}/birim · en yüksek kayıtla fark ${tl(saving)} (%${savingPercent.toFixed(1)}) · zamanında teslim ${delivery?.dated ? `${delivery.onTime}/${delivery.dated}` : "bilinmiyor"} · ortalama ${delivery?.averageDays?.toFixed(1) ?? "bilinmiyor"} gün · puan ${score?.toFixed(1) ?? "yetersiz veri"}/100`,
          href: `/products/${encodeURIComponent(row.productId)}`,
        })));
    }
    case "profit-opportunities": {
      const range = assistantPeriod("30", now);
      const [products, idle, baskets] = await Promise.all([
        getProductMarginReview(storeId, range.from, range.to), getIdleCapitalCandidates(storeId, now), getBasketOpportunities(storeId, now),
      ]);
      const items = products.slice(0, 4).map(row => ({ label: row.name, detail: row.grossProfit === null ? "Tarihsel maliyet eksik" : `Net satış ${tl(row.revenue)} · brüt kâr ${tl(row.grossProfit)}`, href: `/products/${encodeURIComponent(row.id)}` }));
      items.push(...idle.slice(0, 3).map(row => ({
        label: row.name ?? "Stok adayı", detail: `Kampanya veya iade seçeneğini inceleyin · kayıtlı stok değeri adayı ${tl(row.idle.plus(row.excess))}`,
        href: `/products/${encodeURIComponent(row.productId ?? "")}`,
      })));
      items.push(...baskets.pairs.slice(0, 2).map(pair => ({
        label: `${baskets.names.get(pair.left)} / ${baskets.names.get(pair.right)}`,
        detail: "Birlikte satış adayı; ek satış veya kâr garantisi değildir.",
        href: "/smart-assistant?baskets=review#opportunities",
      })));
      return answer(items.length ? "Tahmin" : "Eksik veri", "Son 30 tamamlanmış günde marj ve sepet verisi, stok için son 60 gün incelendi. Bunlar inceleme adaylarıdır; fiyatı değiştirmeden önce kayıtlı alış maliyetini ve satış hacmini kontrol edin.", "/smart-assistant?margin=review#profitability", items);
    }
    case "early-stock-risk": {
      const result = await getProactiveStockRisks(storeId, watchLead, now);
      if (result.status !== "READY") return answer("Eksik veri",
        "Erken stok riski için 1–30 tam gün tedarik süresi girin; süre varsayılmadı.",
        "/smart-assistant?riskWatch=review#early-stock-risk");
      const source = `/smart-assistant?riskWatch=review&watchLead=${result.leadTimeDays}#early-stock-risk`;
      const excluded = result.evaluated - result.checked;
      return answer(result.checked ? "Tahmin" : "Eksik veri",
        `${result.rows.length} erken stok riski adayı. ${result.eligible} uygun ürünün en fazla ${result.limit} adayı tarandı: ${result.evaluated} incelendi, ${result.checked} doğrulanabildi, ${excluded} veri/kalite/teslimat nedeniyle ayrıldı. Kayıtlı teslimat ve sabit günlük talep varsayımıdır; tüm kataloğun güvenli olduğunu göstermez, sipariş veya bütçe onayı değildir.`,
        source, result.rows.slice(0, 8).map(row => ({
          label: row.name,
          detail: `Yaklaşık ${row.firstShortageDays} gün sonra açık; en yüksek tahmini açık ${row.peakShortfall} temel birim. ${row.quality === "HIGH" ? "Yüksek" : "Orta"} model kanıtı. ${row.action === "EXPEDITE" ? "Teslimatı erkene almayı inceleyin." : "Alım ihtiyacını inceleyin."}`,
          href: `/products/${encodeURIComponent(row.id)}`,
        })));
    }
    case "top-actions": {
      const { data, liquidity } = await getAssistantSnapshot(storeId, "30", now, {
        supplierDetails: false, detailedLiquidity: true, receivables: false,
      });
      const rules = overviewRecommendations(data);
      const visible = await visibleRecommendations(storeId, userId, "30", rules, now);
      const items = buildDecisionBrief({
        available: liquidity.available?.toString() ?? null, outgoing: liquidity.horizons[0].outgoing.toString(),
        expense: liquidity.horizons[0].projectedExpense?.toString() ?? null, reserve: reserve?.toString() ?? null,
        payablesIncomplete: liquidity.incomplete, rules, visibleIds: visible.map(item => item.id),
      });
      const first = items[0];
      return answer(first?.kind === "Eksik veri" ? "Eksik veri" : first?.kind === "Senaryo" ? "Tahmin" : "Varsayım",
        first ? `${first.title}. Son 30 günlük görev verisi ve mağazanın kayıtlı rezerv ayarı esas alındı. ${decisionScope}` : `${noUrgentDecision} ${decisionScope}`, first?.href ?? "/smart-assistant#recommendations",
        items.slice(0, 3).map(item => ({ label: item.title, detail: `${item.kind} · ${item.detail}`, href: item.href })));
    }
  }
}
