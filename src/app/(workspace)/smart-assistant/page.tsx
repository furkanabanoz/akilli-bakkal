import { requireCommercialFeature } from "@/lib/saas/tenant-access";
import { resolvePurchaseGuard } from "@/lib/smart-assistant/purchase-guard";
import Link from "next/link";
import { Activity, ArrowUpRight, Boxes, LayoutDashboard, ListChecks, MessagesSquare, PanelRight, RefreshCw, Settings2, Wallet } from "lucide-react";
import { requireRole } from "@/lib/auth-guard";
import { paymentMethodLabel } from "@/lib/payment-labels";
import { getAssistantSnapshot, overviewRecommendations } from "@/lib/smart-assistant/engine";
import { assistantPeriodFilter, assistantPeriods, exampleQuestions } from "@/lib/smart-assistant/conversation";
import { reviewOverdueCustomers } from "@/lib/smart-assistant/finance";
import { getOperatingCashForecast } from "@/lib/smart-assistant/cash-flow-history";
import { combineCashFlowScenario } from "@/lib/smart-assistant/cash-flow-scenarios";
import { getProductMarginReview } from "@/lib/smart-assistant/profitability";
import { compareCompletedSales, getBasketOpportunities, getSalesByPayment, inspectSalesDeviation, reviewSalesActivity } from "@/lib/smart-assistant/sales";
import { coordinatePurchasePlans, estimatePurchasePlan, planCriticalPurchases } from "@/lib/smart-assistant/purchasing";
import { assistantHealth } from "@/lib/smart-assistant/health";
import { simulateMargin } from "@/lib/smart-assistant/scenario";
import { getProductDemand } from "@/lib/smart-assistant/demand-query";
import { upcomingDemandCalendar } from "@/lib/smart-assistant/seasonality";
import { istanbulDateKey } from "@/lib/smart-assistant/time";
import { getCapitalClass, getCapitalOverview, getCapitalDemandMatrix, getFinancialAbc } from "@/lib/smart-assistant/stock-capital";
import { reviewCustomerPortfolio } from "@/lib/smart-assistant/customer-portfolio";
import { getAssistantSettings, getRecommendationMemory, parseSupplyPolicy, recommendationKey, visibleRecommendations } from "@/lib/smart-assistant/preferences";
import { saveAssistantSettings, updateRecommendationState } from "./actions";
import QuestionPanel from "./question-panel";
import PurchaseDecisions from "./purchase-decisions";
import { readMoney } from "@/lib/smart-assistant/decision";
import Decimal from "decimal.js";
import { getOperatingCalendar } from "@/lib/smart-assistant/calendar";
import { assistantAnalysisQueryKeys, compareRecommendationObservation, recommendationTitle } from "@/lib/smart-assistant/recommendation-history";
import { recommendationReviewGuidance } from "@/lib/smart-assistant/recommendations";
import { reviewUnneededPurchases } from "@/lib/smart-assistant/stock-review";
import { prisma } from "@/lib/prisma";
import { getAssistantOrderOutcomes } from "@/lib/smart-assistant/order-outcomes";
import { formatTL as money } from "@/lib/smart-assistant/money";
import { reviewCatalog } from "@/lib/smart-assistant/catalog";
import { replenishmentAssumptions } from "@/lib/smart-assistant/eoq";
import { reviewCompletedCampaigns } from "@/lib/smart-assistant/campaign-review";
import signature from "./signature.module.css";
import CashPosition from "./cash-position";
import AssistantDisclosure from "./assistant-disclosure";
import { getProactiveStockRisks } from "@/lib/smart-assistant/proactive-stock";
import { readProactiveLead } from "@/lib/smart-assistant/proactive-stock-model";
import { buildDecisionBrief, decisionScope, noUrgentDecision } from "@/lib/smart-assistant/decision-brief";

const sections = [
  ["overview", "Genel Bakış", LayoutDashboard], ["finance", "Finans", Wallet],
  ["inventory", "Stok ve Sipariş", Boxes], ["recommendations", "Görevler", ListChecks],
  ["chat", "Asistana Sor", MessagesSquare],
] as const;
const advancedSections = [
  ["daily-summary", "Günlük özet"], ["health", "İşletme sağlığı"], ["calendar", "Takvim"],
  ["sales", "Satış analizi"], ["profitability", "Kârlılık"], ["parties", "Cari hesaplar"],
  ["stock-intelligence", "Stok analizi"], ["opportunities", "Fırsatlar"],
] as const;
const panel = "scroll-mt-36 space-y-4 rounded-2xl border border-border bg-card p-4 text-card-foreground sm:p-6";

function DemandCalendar({ start }: { start: string }) {
  const events = upcomingDemandCalendar(start, 30);
  if (!events.length) return null;
  return <div>
    <p>Önümüzdeki 30 günün özel günleri</p>
    <ul className="list-disc ps-5">
      {events.map(event => <li key={event.day + event.label}>{event.day} · {event.label}</li>)}
    </ul>
    <p className="text-muted-foreground">Takvim uyarısıdır; satış tahmini özel gün etkisine göre ayarlanmadı.</p>
  </div>;
}

const weekdayNames = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];

const financialAbcLabels = {
  A: "ABC A",
  B: "ABC B",
  C: "ABC C",
  NEGATIVE: "Negatif tutar",
  ZERO: "Sıfır tutar",
  UNKNOWN: "Eksik maliyet",
  NO_ACTIVITY: "Satış / iade yok",
};

function FinancialAbc({ title, rows }: {
  title: string;
  rows: Awaited<ReturnType<typeof getFinancialAbc>>["revenue"];
}) {
  return <section className="space-y-2">
    <h3 className="font-semibold">{title}</h3>
    <dl className="grid gap-2 sm:grid-cols-3">
      {rows.map(row => <div key={row.bucket} className="min-w-0 rounded border p-3 [overflow-wrap:anywhere]">
        <dt>{financialAbcLabels[row.bucket]}</dt>
        <dd>{row.products} ürün</dd>
        {row.value !== null && <dd>{money(row.value)}</dd>}
      </div>)}
    </dl>
  </section>;
}

export default async function SmartAssistantPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { storeId, id, role, name, storeName } = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialFeature(storeId, "SMART_ASSISTANT");
  const { period, lead, safety, budget, reserve, commitments, cashGuard, calendar, memory, hold, forecast, margin, sales, expense, baskets, ageing, obligations, portfolio, demand, stockQuery, catalog, catalogFilter, campaigns, riskWatch, watchLead, liquidity: liquidityMode, product: scenarioProduct, price, cost, volume, settings: settingsResult } = await searchParams;
  const settings = await getAssistantSettings(storeId);
  const capitalMode = (await searchParams).capital;
  const settingsPanel = role === "OWNER" && <details id="assistant-settings" open={settings?.enabled === false || settingsResult === "invalid" || settingsResult === "saved"} className={panel}>
    <summary className="min-h-11 cursor-pointer py-3 font-semibold">Mağaza ayarları</summary>
    <form action={saveAssistantSettings} className="grid gap-4 border-t border-border pt-3 text-sm [&_input:not([type=checkbox])]:mt-1 [&_input:not([type=checkbox])]:min-h-11 [&_input:not([type=checkbox])]:w-full">
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={settings?.enabled ?? true} /> Asistan etkin</label>
      <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">Sipariş planlama</legend>
        <label>Varsayılan tedarik (gün)<input className="block rounded border bg-background p-2" name="lead" type="number" min={0} max={365} defaultValue={settings?.leadTimeDays ?? undefined} aria-describedby="assistant-order-defaults" /></label>
        <label>Varsayılan güvenlik stoğu<input className="block rounded border bg-background p-2" name="safety" inputMode="decimal" maxLength={12} defaultValue={settings?.safetyStock?.toString()} aria-describedby="assistant-order-defaults" /></label>
        <p id="assistant-order-defaults" className="text-sm text-muted-foreground sm:col-span-2">Sipariş varsayımlarını kaldırmak için iki alanı da boş bırakın.</p>
      </fieldset>
      <fieldset className="grid min-w-0 gap-3 border-t border-border pt-3 sm:grid-cols-2">
        <legend className="pr-2 font-semibold">Bütçe ve kasa</legend>
        <label>Varsayılan plan bütçesi (KDV hariç TL)<input className="block rounded border bg-background p-2" name="orderBudget" inputMode="decimal" maxLength={16} defaultValue={settings?.orderBudget?.toFixed(2)} /></label>
        <label>Asgari kasa rezervi (TL)<input className="block rounded border bg-background p-2" name="cashReserve" inputMode="decimal" maxLength={16} defaultValue={settings?.cashReserve?.toFixed(2)} /></label>
      </fieldset>
      <button className="min-h-11 justify-self-start rounded-lg bg-primary px-4 font-semibold text-primary-foreground">Ayarları kaydet</button>
    </form>
    {settingsResult === "invalid" && <p role="status" className="text-sm">İki sipariş varsayımını birlikte girin; bütçe ve rezerv boş veya geçerli, negatif olmayan TL tutarı olmalı.</p>}
    {settingsResult === "saved" && <p role="status" className="text-sm">Mağaza ayarları kaydedildi.</p>}
  </details>;
  if (settings?.enabled === false) return <main data-ui-page="admin" className="mx-auto max-w-6xl space-y-4 bg-background p-4 text-foreground">
    <h1 className="text-2xl font-semibold">Akıllı Asistan</h1>
    <p>Bu mağazada Akıllı Asistan kapalı.</p>
    {settingsPanel}
  </main>;
  const selected = assistantPeriodFilter(period);
  const supply = lead !== undefined || safety !== undefined
    ? parseSupplyPolicy(typeof lead === "string" ? lead : null, typeof safety === "string" ? safety : null)
    : { leadTimeDays: settings?.leadTimeDays ?? undefined, safetyStock: settings?.safetyStock?.toString() };
  const { leadTimeDays, safetyStock } = supply;
  const now = new Date();
  const riskLead = readProactiveLead(watchLead === undefined ? leadTimeDays : watchLead);
  const proactiveStock = riskWatch === "review" ? await getProactiveStockRisks(storeId, riskLead, now) : null;
  const [capitalOverview, capitalMatrix, financialAbc] = capitalMode === "review"
    ? await Promise.all([getCapitalOverview(storeId), getCapitalDemandMatrix(storeId, now), getFinancialAbc(storeId, now)])
    : [null, null, null];
  const reserveInput = reserve === undefined || reserve === ""
    ? settings?.cashReserve?.toFixed(2) ?? ""
    : typeof reserve === "string" ? reserve : "invalid";
  const reserveAmount = readMoney(reserveInput);
  const [{ data, brief, trade, cash, liquidity }, projection] = await Promise.all([
    getAssistantSnapshot(storeId, selected, now, {
      supplierDetails: obligations === "review",
      detailedLiquidity: true,
      receivables: liquidityMode === "review" || forecast === "cash",
    }),
    forecast === "cash" ? getOperatingCashForecast(storeId, now) : null,
  ]);
  const budgetInput = budget === undefined ? settings?.orderBudget?.toFixed(2) ?? "" : typeof budget === "string" ? budget : "invalid";
  const validatedBudget = readMoney(budgetInput)?.toFixed(2) ?? null;
  const invalidBudget = budgetInput !== "" && validatedBudget === null;
  const { rows, plan } = await planCriticalPurchases(storeId, data.stock.lowStock, { leadTimeDays, safetyStock }, invalidBudget ? "0" : validatedBudget, now);
  const paymentInput = commitments === undefined ? "" : typeof commitments === "string" ? commitments : "invalid";
  const paymentAmount = readMoney(paymentInput);
  const cashScenario = cashGuard !== undefined || paymentInput !== "";
  const invalidCashGuard = cashGuard !== undefined && cashGuard !== "1";
  const invalidPayment = paymentInput !== "" && paymentAmount === null;
  const calendarWindow = calendar === "today" || calendar === "tomorrow" || calendar === "7" || calendar === "30" ? calendar : null;
  const payables = cashScenario || obligations === "review" || calendarWindow ? liquidity.payables : null;
  const supplierDue = cashScenario || obligations === "review" ? payables : null;
  const knownDue = payables?.accounts
    .reduce((sum, account) => sum.plus(account.overdue.toString()).plus(account.due.toString()), new Decimal(0));
  const minimumReserve = settings?.cashReserve;
  const invalidReserve = (reserveInput !== "" && reserveAmount === null)
    || (minimumReserve != null && (reserveAmount === null
      || reserveAmount.lt(minimumReserve.toString())));
  const automaticGuard = !cashScenario && (reserveAmount !== null || invalidReserve);
  const purchaseGuard = resolvePurchaseGuard({
    manual: cashScenario,
    automatic: automaticGuard,
    invalid: invalidCashGuard || invalidPayment || invalidReserve,
    incomplete: liquidity.incomplete,
    drawer: cash?.toString() ?? null,
    reserve: reserveAmount,
    commitments: paymentAmount,
    knownDue: knownDue ?? null,
    capacity: liquidity.horizons[2].purchaseCapacity,
  });
  const grossLimit = purchaseGuard.limit;
  const netLimit = readMoney(validatedBudget);
  const planningQuery = {
    ...(budget !== undefined || budgetInput !== "" ? { budget: budgetInput } : {}),
    ...(reserveInput !== "" ? { reserve: reserveInput } : {}),
    ...(paymentInput !== "" ? { commitments: paymentInput } : {}),
    ...(cashScenario ? { cashGuard: invalidCashGuard ? "invalid" : "1" } : {}),
    ...(lead !== undefined ? { lead: typeof lead === "string" ? lead : "invalid" } : leadTimeDays !== undefined ? { lead: leadTimeDays } : {}),
    ...(safety !== undefined ? { safety: typeof safety === "string" ? safety : "invalid" } : safetyStock !== undefined ? { safety: safetyStock } : {}),
  };

  const planningFields = Object.entries(planningQuery).map(([key, value]) =>
    <input key={key} type="hidden" name={key} value={value} />
  );
  const analysisQuery = await searchParams;
  const sectionQuery = Object.fromEntries(assistantAnalysisQueryKeys.flatMap(key => {
    const value = analysisQuery[key];
    return typeof value === "string" && value.length <= 64 ? [[key, value]] : [];
  }));
  const navigationQuery = { ...sectionQuery, ...planningQuery };
  const sectionFields = Object.entries(sectionQuery).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />);

  const businessCalendar = calendarWindow ? await getOperatingCalendar(storeId, id, calendarWindow, now, payables?.accounts) : null;
  const excessReview = hold === "review" ? await reviewUnneededPurchases(storeId, now) : null;
  const catalogPage = typeof catalog === "string" && /^[1-9]\d{0,6}$/.test(catalog) ? Number(catalog) : null;
  const catalogTerm = typeof catalogFilter === "string" ? catalogFilter.trim().slice(0, 60) : "";
  const catalogResult = catalogPage ? await reviewCatalog(storeId, catalogPage, catalogTerm, supply, now) : null;
  const catalogNeeds = catalogResult?.rows.filter(row => row.purchaseQuantity !== null)
    .sort((a, b) => Number(b.critical) - Number(a.critical))
    .map(row => ({ productId: row.product.id, quantity: row.purchaseQuantity! }));
  const purchaseCandidates = new Set([...(plan?.lines ?? []), ...(catalogNeeds ?? [])].map(row => row.productId));
  const excessWithoutConflicts = excessReview?.filter(row => !purchaseCandidates.has(row.product.id));
  const canCompare = !invalidBudget && !invalidReserve && !invalidCashGuard && !invalidPayment && (budgetInput === "" || netLimit !== null) && (netLimit !== null || grossLimit !== null) &&
    !purchaseGuard.blocked;
  const catalogPlan = catalogNeeds?.length && canCompare ? await estimatePurchasePlan(storeId, catalogNeeds, null, now) : null;
  const decisionPlan = catalogPage === null ? plan : catalogPlan;
  const names = new Map((catalogResult?.rows ?? rows).map(({ product }) => [product.id, product.name]));
  const purchaseOptions = decisionPlan && canCompare ? coordinatePurchasePlans(rows, decisionPlan, netLimit, grossLimit, leadTimeDays,
    catalogResult ? new Set(catalogResult.rows.filter(row => row.critical).map(row => row.product.id)) : undefined) : null;
  const preferred = purchaseOptions?.[1];
  const campaignResults = campaigns === "review" ? await reviewCompletedCampaigns(storeId, now) : null;
  const catalogQuery = typeof stockQuery === "string" ? stockQuery.trim().slice(0, 60) : "";
  const catalogMatches = catalogQuery ? await prisma.product.findMany({
    where: { storeId, active: true, name: { contains: catalogQuery, mode: "insensitive" } },
    select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 21,
  }) : null;
  const demandChoices = catalogMatches?.slice(0, 20) ?? rows.map(({ product }) => product);
  const selectedDemand = typeof demand === "string" ? demandChoices.find(product => product.id === demand) : undefined;
  const [demandResult, capitalClass] = selectedDemand ? await Promise.all([
    getProductDemand(storeId, selectedDemand.id, now), getCapitalClass(storeId, selectedDemand.id),
  ]) : [null, null];
  const demandDaily = demandResult?.forecast && demandResult.forecast.evidence.quality !== "LOW" ? new Decimal(demandResult.forecast.daily) : null;
  const currentQuantity = demandResult?.product.inventory?.quantity;
  const withoutReceipts = demandDaily?.gt(0) && currentQuantity && currentQuantity.gte(0)
    ? new Decimal(currentQuantity.toString()).div(demandDaily) : null;
  const marginReview = margin === "review" || margin === "profit"
    ? await getProductMarginReview(storeId, data.range.from, data.range.to, margin) : null;
  const [paymentRows, salesComparison, expenseIncrease, opportunities, overdue, salesActivity, salesDeviation, customerPortfolio] = await Promise.all([
    sales === "review" ? getSalesByPayment(storeId, data.range.from, data.range.to) : null,
    sales === "review" && (selected === "7" || selected === "30") ? compareCompletedSales(selected, storeId, now) : null,
    expense === "review" ? data.anomaly : null,
    baskets === "review" ? getBasketOpportunities(storeId, now) : null,
    ageing === "review" ? reviewOverdueCustomers(storeId, now) : null,
    sales === "review" ? reviewSalesActivity(storeId, data.range.from, data.range.to) : null,
    sales === "deviation" ? inspectSalesDeviation(storeId, now) : null,
    portfolio === "review" ? reviewCustomerPortfolio(storeId, now) : null,
  ]);
  const rules = overviewRecommendations(data);
  const [recommendations, recommendationMemory, ordersFollowUp] = await Promise.all([
    visibleRecommendations(storeId, id, selected, rules, now),
    memory === "review" ? getRecommendationMemory(storeId, id) : null,
    memory === "review" ? getAssistantOrderOutcomes(storeId, id, role === "OWNER" ? "store" : "own") : null,
  ]);
  const liveRecommendations = new Map(rules.map(item => [recommendationKey(item.id, selected), item]));
  const maxBaskets = Math.max(1, ...(salesActivity?.days.map(day => day.baskets) ?? []));
  const scenarioRows = marginReview?.filter(item => item.grossProfit !== null && item.revenue.gt(0)) ?? [];
  const basis = scenarioRows.find(row => row.id === scenarioProduct);
  const scenario = basis?.grossProfit && typeof price === "string" && typeof cost === "string" && (volume === undefined || typeof volume === "string")
    ? simulateMargin(basis.revenue.toString(), basis.grossProfit.toString(), price, cost, volume) : null;
  const healthHorizon = liquidity.horizons[2];
  const health = assistantHealth({
    cashCoverage: !liquidity.incomplete && liquidity.available !== null && healthHorizon.expenses !== null
      ? { available: liquidity.available.toString(), obligations: healthHorizon.outgoing.plus(healthHorizon.expenses).toString() } : undefined,
    supplierCoverage: !liquidity.incomplete ? {
      overdue: liquidity.payables.accounts.reduce((sum, account) => sum.plus(account.overdue.toString()), new Decimal(0)).toString(),
      dueWithin30: healthHorizon.outgoing.toString(),
    } : undefined,
    capitalCoverage: capitalOverview && capitalMatrix && !capitalOverview.some(row => row.bucket === "UNKNOWN" || row.bucket === "ZERO") && !capitalMatrix.some(row => row.xyz === "UNKNOWN") ? {
      total: capitalMatrix.reduce((sum, row) => sum.plus(row.value.toString()), new Decimal(0)).toString(),
      excess: capitalMatrix.reduce((sum, row) => sum.plus(row.excess.toString()), new Decimal(0)).toString(),
    } : undefined,
    activeProducts: data.stock.activeProductCount, criticalProducts: data.stock.lowStockCount,
    netSales: data.sales.netSales.toString(), grossProfit: data.sales.unknownCostCount ? null : data.sales.grossProfit.toString(),
    cash: cash?.toString() ?? null, debtors: trade.assessed, exceededCredit: trade.limits.exceeded,
    comparableSales: { current: brief.daily.netSales.toString(), previous: brief.previous.netSales.toString() },
    cashClosures: { total: data.cashClosures, discrepancies: data.cashDifferences },
  });
  const localHour = Number(new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", hourCycle: "h23" }).format(now));
  const greeting = localHour < 12 ? "Günaydın" : localHour < 18 ? "Merhaba" : "İyi akşamlar";
  const firstName = name?.includes("@") ? null : name?.trim().split(/\s+/, 1)[0];
  const dueThisWeek = liquidity.horizons[0].outgoing;
  const maximumFlow = Decimal.max(0, ...liquidity.horizons.flatMap(item => [item.outgoing, item.incoming ?? 0, item.expenses ?? 0]));
  const planSuppliers = new Set(decisionPlan?.lines.flatMap(line =>
    line.price && preferred?.ids.includes(line.productId) ? [line.price.supplierId] : [])).size;
  const decisions = buildDecisionBrief({
    available: liquidity.available?.toString() ?? null, outgoing: dueThisWeek.toString(),
    expense: liquidity.horizons[0].projectedExpense?.toString() ?? null,
    reserve: invalidReserve ? "invalid" : reserveAmount?.toString() ?? null,
    payablesIncomplete: liquidity.incomplete, rules, visibleIds: recommendations.map(item => item.id),
    proactive: proactiveStock?.status === "READY" && proactiveStock.leadTimeDays !== null
      ? { count: proactiveStock.rows.length, checked: proactiveStock.checked, evaluated: proactiveStock.evaluated, leadDays: proactiveStock.leadTimeDays } : undefined,
    purchase: { count: preferred?.ids.length ?? 0, net: preferred?.net.toString() ?? null,
      guardRequired: purchaseGuard.required, blocked: purchaseGuard.blocked, invalid: invalidBudget },
  });
  const primary = decisions[0];
  function decisionHref(href: string) {
    if (!href.startsWith("/smart-assistant")) return href;
    const url = new URL(href, "https://assistant.invalid");
    return { pathname: url.pathname, query: { ...navigationQuery, period: selected, ...Object.fromEntries(url.searchParams) }, hash: url.hash.slice(1) };
  }
  return <main data-ui-page="admin" className={`${signature.workspace} mx-auto max-w-[1700px] min-w-0 space-y-4 px-3 pb-10 pt-5 sm:px-6 lg:px-8 lg:pt-6`}>
    <header id="overview" className={`${signature.masthead} flex scroll-mt-24 flex-wrap items-center justify-between gap-3 pb-4`}>
      <div className="flex min-w-0 items-center gap-3">
        <span className={`${signature.brand} grid size-11 shrink-0 place-items-center`}><Activity className="size-5" aria-hidden="true" /></span>
        <div className="min-w-0">
          <h1 className={`${signature.editorial} text-2xl leading-none sm:text-[1.875rem]`}>Akıllı Asistan</h1>
          <p className="mt-1 text-xs text-[var(--signature-muted)] [overflow-wrap:anywhere]">{storeName} · <time dateTime={data.calculatedAt.toISOString()}>Analiz {data.calculatedAt.toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" })}</time></p>
        </div>
      </div>
      <form className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="assistant-period" className="sr-only">Dönem</label>
        <select id="assistant-period" name="period" defaultValue={selected} className="min-h-11 max-w-full rounded-xl border bg-card px-3 text-sm">
          {Object.entries(assistantPeriods).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        {planningFields}
        {sectionFields}
        <button className="inline-flex min-h-11 items-center gap-2 rounded-xl border bg-card px-3 font-medium hover:bg-muted"><RefreshCw className="size-4" aria-hidden="true" /> Yenile</button>
        {role === "OWNER" && <a href="#assistant-settings" aria-label="Asistan ayarları" className="grid size-11 place-items-center rounded-xl border bg-card hover:bg-muted"><Settings2 className="size-4" aria-hidden="true" /></a>}
      </form>
    </header>
    <nav aria-label="Asistan bölümleri" className={`${signature.navigation} flex min-w-0 flex-wrap gap-1 pb-1`}>
      {sections.map(([key, label, Icon]) => <a key={key} href={`#${key}`} className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
        <Icon className="size-3.5" aria-hidden="true" />{label}
      </a>)}
    </nav>
    <details className={signature.moreNav}>
      <summary>Diğer analizler</summary>
      <div className="flex flex-wrap gap-2">{advancedSections.map(([key, label]) => <a key={key} href={`#${key}`} className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm underline">{label}</a>)}</div>
    </details>
    <dl className={signature.metrics} aria-label="Seçili dönem finansal özeti">
      {[
        ["Net satış · KDV hariç", money(data.sales.netSales)],
        ["Brüt kâr · giderler hariç", data.sales.unknownCostCount ? "Maliyet eksik" : money(data.sales.grossProfit)],
        ["Kasa ve banka tabanı", liquidity.available === null ? "Kayıt yok" : money(liquidity.available)],
        ["Kritik stok · güncel", `${data.stock.lowStockCount} ürün`],
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_17rem]">
      <section className={`${signature.hero} min-w-0 p-5 sm:p-7 xl:col-start-1 xl:row-start-1`} aria-labelledby="daily-brief">
        <p className={`${signature.heroMuted} text-sm font-medium [overflow-wrap:anywhere]`}>{greeting}{firstName ? `, ${firstName}` : ""}.</p>
        <h2 id="daily-brief" className={`${signature.editorial} mt-2 max-w-[20ch] text-[clamp(2rem,4vw,3.8rem)] leading-[1.02]`}>{primary?.title ?? noUrgentDecision}</h2>
        <p className={`${signature.heroMuted} mt-3 max-w-xl text-sm leading-6`}>{primary ? `${primary.kind} · ${primary.detail}` : decisionScope}</p>
        <div className={`${signature.heroLedger} mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4`}>
          <div className="min-w-0">
            <p className={`${signature.heroMuted} text-xs`}>Dengeli satın alma · KDV hariç</p>
            <p className="mt-1 text-lg font-semibold tabular-nums sm:text-xl">{preferred?.ids.length ? money(preferred.net) : "Hazır plan yok"}</p>
            {preferred?.ids.length ? <p className={`${signature.heroMuted} text-xs`}>{preferred.ids.length} ürün · {planSuppliers} tedarikçi</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {primary && <Link prefetch={false} href={decisionHref(primary.href)} className={`${signature.heroButton} inline-flex min-h-11 items-center gap-2 rounded-md px-4 text-sm font-semibold`}>Kararı incele<ArrowUpRight className="size-4" aria-hidden="true" /></Link>}
            {primary?.href !== "/smart-assistant#inventory" && <a href="#inventory" className={`${signature.heroLedger} inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium`}>Satın alma</a>}
          </div>
        </div>
      </section>
      <div id="chat" className="min-w-0 scroll-mt-24 xl:col-start-1 xl:row-start-2"><QuestionPanel key={`${storeId}:${id}:${JSON.stringify(planningQuery)}:${String(watchLead)}`} examples={exampleQuestions} scenario={{ ...planningQuery, ...(watchLead !== undefined ? { watchLead: typeof watchLead === "string" ? watchLead : "invalid" } : {}) }}
        proactive={primary?.detail} /></div>
      <aside className={`${signature.rail} min-w-0 px-4 py-3 xl:col-start-2 xl:row-span-2 xl:row-start-1`} aria-label="İşletme bağlamı">
        <details open>
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 font-semibold">Karar masası <PanelRight className="size-4" aria-hidden="true" /></summary>
          <dl className={`${signature.railSection} space-y-2 py-3 text-sm tabular-nums`}>
            <div className="flex flex-wrap justify-between gap-x-2"><dt>Kasa ve banka tabanı</dt><dd className="font-semibold">{liquidity.available === null ? "Kayıt yok" : money(liquidity.available)}</dd></div>
            <div className="flex flex-wrap justify-between gap-x-2"><dt>7 günlük belgeli ödeme</dt><dd className="font-semibold">{money(dueThisWeek)}</dd></div>
            <div className="flex flex-wrap justify-between gap-x-2"><dt>Kritik stok</dt><dd className="font-semibold">{data.stock.lowStockCount} ürün</dd></div>
          </dl>
          <h3 className={`${signature.eyebrow} ${signature.railSection} pt-3`}>Sıradaki kararlar</h3>
          {decisions.length <= 1 && <p className="my-3 text-sm">Başka öncelikli karar görünmüyor.</p>}
          {decisions.slice(1, 4).map(item => <details className={`${signature.railRow} mt-2 text-sm`} key={item.id}>
            <summary className="min-h-11 cursor-pointer py-2 font-medium">{item.title}</summary>
            <p className="text-xs leading-5 text-[var(--signature-muted)]">{item.kind} · {item.detail}</p>
            <div className="flex flex-wrap gap-x-3"><Link prefetch={false} className="inline-flex min-h-10 items-center text-xs underline" href={decisionHref(item.href)}>Kaynağı aç</Link></div>
          </details>)}
          <div className="flex flex-wrap gap-x-3"><a className="inline-flex min-h-10 items-center text-xs underline" href="#recommendations">Görevleri yönet</a><a className="inline-flex min-h-10 items-center text-xs underline" href="#early-stock-risk">Erken stok riski</a></div>
          <a href="#calendar" className={`${signature.railSection} mt-2 flex min-h-11 items-center justify-between text-sm font-medium`}>İşletme takvimi <ArrowUpRight className="size-4" aria-hidden="true" /></a>
        </details>
      </aside>
      </div>
    <details id="daily-summary" className={panel}>
      <summary className="min-h-11 cursor-pointer py-2"><h2 className="inline text-base font-semibold">Günlük yönetici özeti</h2></summary>
      <p className="text-sm text-muted-foreground">
        {brief.daily.netSales.eq(brief.previous.netSales) ? "Net satış, dün aynı saate kadarki tutarla eşit."
          : brief.daily.netSales.gt(brief.previous.netSales) ? "Net satış, dün aynı saate göre arttı."
            : "Net satış, dün aynı saate göre azaldı."} {data.stock.lowStockCount
          ? `${data.stock.lowStockCount} ürün kritik stokta; siparişleri planlamadan önce açık teslimatları kontrol edin.`
          : "Minimum seviyede veya altında aktif ürün bulunmuyor."}
      </p>
      <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/50 p-3 sm:grid-cols-3 sm:p-4">
        <div><dt className="text-xs text-muted-foreground">Bugünkü net satış · KDV hariç</dt><dd className="text-xl font-semibold tabular-nums">{money(brief.daily.netSales)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Bugünkü brüt kâr</dt><dd className="text-xl font-semibold tabular-nums">{brief.daily.unknownCostCount ? "Maliyet eksik" : money(brief.daily.grossProfit)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Dün aynı saate kadar net satış</dt><dd className="text-xl font-semibold tabular-nums">{money(brief.previous.netSales)}</dd></div>
      </dl>
      <p className="text-sm">{brief.baskets._count} satış · Ortalama sepet: {brief.baskets._avg.total === null ? "Hesaplanamadı" : money(brief.baskets._avg.total)} <span className="text-muted-foreground">(KDV dahil fiş tutarı; iadeler düşülmeden)</span></p>
      {preferred && <p className="text-sm">Bugün {preferred.ids.length
        ? `${preferred.ids.slice(0, 3).map(productId => names.get(productId)).join(", ")} için dengeli planı inceleyin; tahmini KDV hariç üst tutar ${money(preferred.net)}.`
        : "Girilen sınırlar içinde doğrulanmış sipariş kalemi yok; mevcut teslimatları ve bütçeyi kontrol edin."}
        {preferred.deferred.length > 0 && ` ${preferred.deferred.length} fiyatı bilinen kalem bu plana alınmadı.`} <a className="underline" href="#inventory">Planı aç</a></p>}
      {automaticGuard && <p className="text-sm">{grossLimit === null
        ? "Nakit tabanı, belgeli ödemeler veya gider bütçesi yeterince doğrulanamadı. Nakit sınırı olan plan hazırlanmadı."
        : `Rezerv, belgeli ödemeler ve kalan sabit gider bütçesi sonrası KDV dahil alış sınırı: ${money(grossLimit)}. Tahsilat beklentileri bu tutara eklenmedi.`}</p>}
      {!cashScenario && <p className="text-sm">{liquidity.horizons[0].outgoing.gt(0) && <>
        Siparişten önce, bugün 7 günlük vade listesini kontrol edin: {money(liquidity.horizons[0].outgoing)} belgeli ödeme var.
        Ödemeye nakit ayırmazsanız tedarikçi bakiyesi gecikebilir.{" "}
      </>}<Link className="underline" prefetch={false} href={{ query: { ...navigationQuery, period: selected, liquidity: "review" }, hash: "finance" }}>Nakit kararını incele</Link></p>}
    </details>
    <AssistantDisclosure id="calendar" title="İşletme takvimi" initialOpen={calendarWindow !== null} className={panel}>
      <h2 className="font-semibold">İşletme takvimi</h2>
      <nav aria-label="Takvim aralığı" className="flex flex-wrap gap-2 text-sm">
        {([["today", "Bugün"], ["tomorrow", "Yarın"], ["7", "7 gün"], ["30", "30 gün"]] as const).map(([key, label]) =>
          <Link className="rounded border px-3 py-1.5" key={key} prefetch={false} aria-current={calendar === key ? "true" : undefined} href={{
            query: { ...navigationQuery, period: selected, calendar: key }, hash: "calendar",
          }}>{label}</Link>)}
      </nav>
      {businessCalendar && <>
        <p className="text-sm text-muted-foreground">Uzlaşan örneklemdeki tedarikçi vadeleri, kayıtlı teslim beklentileri, kampanya başlangıçları ve kişisel ertelemeler. Teslim tarihi ödeme taahhüdü değildir; kapsam dışı borçların yokluğu anlamına gelmez.</p>
        {!businessCalendar.items.length && <p className="text-sm">Bu aralıkta kayıtlı takvim olayı yok.</p>}
        {businessCalendar.items.map(item => <article key={`${item.category}:${item.key}`} className="flex flex-wrap items-baseline gap-2 border-t pt-2 text-sm">
          <time dateTime={item.date} className="tabular-nums">{item.date.split("-").reverse().join(".")}</time>
          <span className="text-muted-foreground">{item.category}</span><Link className="underline" href={item.href}>{item.title}</Link>
        </article>)}
        {businessCalendar.truncated && <p className="text-sm text-muted-foreground">Her olay türünün ilk 12 kaydı gösteriliyor.</p>}
      </>}
    </AssistantDisclosure>
    <details id="health" className={panel}>
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">İşletme sağlık göstergesi · {health.overall === null ? "Yetersiz veri" : `${health.overall}/100${health.coverage < health.signals.length ? " (kısmi)" : ""}`} · {health.coverage}/{health.signals.length} ölçüm · %{health.coveredWeight} ağırlık kapsamı</summary>
      <p className="text-sm text-muted-foreground">En az iki ölçüm varsa ölçülebilen bileşenler eşit ağırlıklıdır. Bu gösterge işletmenin tamamı için kredi veya ödeme gücü puanı değildir.</p>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {health.signals.map(signal => <div key={signal.title} className="rounded-lg border p-3 text-sm">
          <dt className="font-medium">{signal.title}</dt><dd>{signal.score === null ? "Ölçülmedi" : `${Math.round(signal.score)}/100`}</dd>
          <dd className="text-xs text-muted-foreground">{signal.evidence}</dd>
        </div>)}
      </dl>
    </details>

    <AssistantDisclosure id="sales" title="Satış analizi" initialOpen={sales !== undefined} className={panel}>
      <h2 className="font-semibold">Satış hareketleri</h2>
      <p className="text-sm">{data.transactions} satış işlemi (iptal edilenler hariç).</p>
      {sales === "deviation" ? <p className="text-sm">
        {salesDeviation ? `Dünkü kayıtlı fiş hacminde ${salesDeviation.direction === "up" ? "artış" : "düşüş"}: ${money(salesDeviation.actual)}, aynı haftanın günü olan ${salesDeviation.days} önceki satış gününün ortancası ${money(salesDeviation.baseline)}. KDV dahil, iadeler öncesi; inceleme sinyalidir.`
          : "Dünkü kayıtlı satışta istatistiksel sapma saptanmadı veya benzer günlerden yeterli kayıt yok."}
      </p> : <Link className="text-sm underline" prefetch={false} href={{ query: { ...navigationQuery, period: selected, sales: "deviation" }, hash: "sales" }}>Dünkü satış sapmasını incele</Link>}
      {paymentRows === null ? <Link className="text-sm underline" prefetch={false} href={{ query: { ...navigationQuery, period: selected, sales: "review" } }}>Ödeme dağılımını ve dönem kıyasını incele</Link> : <>
        <p className="text-sm text-muted-foreground">Ödeme tutarları KDV dahil, iadeler düşülmüştür. Ayrıştırılamayan eski çoklu ödemeler ayrı gösterilir.</p>
        <dl className="flex flex-wrap gap-3 text-sm">
          {paymentRows.map(row => <div key={row.method}><dt>{paymentMethodLabel(row.method)}</dt><dd className="font-semibold">{money(row.total)}</dd></div>)}
        </dl>
        {!paymentRows.length && <p className="text-sm">Bu dönemde ödeme hareketi yok.</p>}
        {salesActivity && <div className="space-y-2 border-t pt-3">
          <h3 className="text-sm font-medium">Günlük satış fişi yoğunluğu</h3>
          <p className="text-sm text-muted-foreground">İptaller hariç; yalnızca satış kaydı olan günler. Satış tutarları KDV dahil ve iadeler öncesidir. Seçili dönemde ayrıca {salesActivity.refunds._count} iade belgesi ({money(salesActivity.refunds._sum.total)}) kaydedildi.</p>
          <ol className="max-h-64 space-y-2 overflow-auto text-sm">
            {salesActivity.days.map(day => <li key={day.day} className="grid gap-1">
              <span className="flex flex-wrap justify-between gap-2"><time dateTime={day.day}>{day.day.split("-").reverse().join(".")}</time>
                <span>{day.baskets} fiş · {money(day.total)} · indirim {money(day.discounts)}</span></span>
              <progress max={maxBaskets} value={day.baskets} aria-label={`${day.day} fiş sayısı`} className="h-1.5 w-full accent-primary" />
            </li>)}
          </ol>
        </div>}
        {salesComparison
          ? <p className="text-sm">Önceki eşit uzunluktaki tamamlanmış döneme göre net satış: {money(salesComparison.previous)} → {money(salesComparison.current)}{salesComparison.change === null ? " (yüzdelik değişim hesaplanamadı)" : ` (%${salesComparison.change.toFixed(1)})`}.</p>
          : <p className="text-sm">Eşit uzunlukta dönem kıyası için son 7 veya son 30 tamamlanmış günü seçin.</p>}
      </>}
    </AssistantDisclosure>
    <AssistantDisclosure id="parties" title="Müşteriler ve tedarikçiler" initialOpen={ageing !== undefined || obligations !== undefined || portfolio !== undefined} className={panel}>
      <h2 className="font-semibold">Müşteriler ve tedarikçiler</h2>
      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><dt>Pozitif müşteri borcu</dt><dd className="font-medium">{money(trade.customers._sum.balance)}</dd></div>
        <div><dt>Pozitif tedarikçi borcu</dt><dd className="font-medium">{money(trade.suppliers._sum.balance)}</dd></div>
        <div><dt>Veresiye limiti</dt><dd>{trade.limits.approaching} eşikte (%90+) · {trade.limits.exceeded} aşım</dd></div>
      </dl>
      <p className="text-sm text-muted-foreground">Pozitif ticari bakiyeler vadesi geçmiş borç anlamına gelmez.</p>
      {customerPortfolio === null ? <Link className="block text-sm underline" prefetch={false} href={{ query: { ...navigationQuery, period: selected, portfolio: "review" }, hash: "parties" }}>Müşteri portföyünü incele</Link> : <div className="space-y-3 rounded-lg border p-3 text-sm">
        <h3 className="font-medium">Müşteri portföyü</h3>
        <p>Son 30 tamamlanmış günde {customerPortfolio.collections.count} kayıtlı tahsilat · {money(customerPortfolio.collections.total)}. Tahsilat satış geliri değildir.</p>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <h4 className="font-medium">En yüksek açık ticari bakiyeler</h4>
            {!customerPortfolio.balances.length && <p className="text-muted-foreground">Pozitif bakiye kaydı yok.</p>}
            <ul>{customerPortfolio.balances.map(row => <li key={row.id} className="flex flex-wrap justify-between gap-2 border-b py-1.5">
              <Link href={`/customers/${encodeURIComponent(row.id)}`} className="underline">{row.name}</Link><span>{money(row.balance)}</span>
            </li>)}</ul>
          </div>
          <div>
            <h4 className="font-medium">Müşteriye bağlı satış · son 30 tamamlanmış gün</h4>
            <p className="text-xs text-muted-foreground">Bu dönemde fişi olan ilk 10 müşteri. Net tutar iadeler düşülerek, ortalama sepet iadeler öncesi hesaplanır. Tutarlar KDV dahil.</p>
            {!customerPortfolio.activity.length && <p className="text-muted-foreground">Müşteriye bağlı satış kaydı yok.</p>}
            <ul>{customerPortfolio.activity.map(row => <li key={row.id} className="border-b py-1.5">
              <Link href={`/customers/${encodeURIComponent(row.id)}`} className="underline">{row.name}</Link>
              <span className="block">{money(row.net)} net · {row.sales} fiş · ortalama {money(row.averageBasket)}</span>
            </li>)}</ul>
          </div>
        </div>
      </div>}
      {overdue === null ? <Link className="text-sm underline" prefetch={false} href={{ query: { ...navigationQuery, period: selected, ageing: "review" }, hash: "parties" }}>Gecikmiş müşteri alacaklarını incele</Link> : <>
        <p className="text-sm text-muted-foreground">{overdue.reviewed} pozitif bakiyeli müşteri incelendi. Vadesi bilinmeyen tutarlar gecikmiş alacağa dahil edilmedi.</p>
        <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          {([["Vadesi gelmemiş", overdue.aging.current], ["0–30 gün", overdue.aging.days30], ["31–60 gün", overdue.aging.days60], ["61–90 gün", overdue.aging.days90], ["90 gün üzeri", overdue.aging.older], ["Sınıflandırılamayan", overdue.aging.unclassified]] as const).map(([label, amount]) => <div key={label} className="rounded-lg border p-3"><p className="text-muted-foreground">{label}</p><p className="font-semibold">{money(amount)}</p></div>)}
        </div>
        <p className="text-xs text-muted-foreground">Bugün vadeli belgeler 0–30 gün grubundadır. Vadesi bilinmeyen bakiye ayrı gösterilir.</p>
        {!overdue.results.length && <p className="text-sm">İncelenen hesaplarda doğrulanmış gecikme bulunmadı.</p>}
        {overdue.results.map(account => <div key={account.id} className="flex flex-wrap justify-between gap-2 border-t py-2 text-sm">
          <Link className="underline" href={`/customers/${encodeURIComponent(account.id)}`}>{account.name}</Link>
          <span>{money(account.overdue)} vadesi geçmiş</span>
        </div>)}
      </>}
      {supplierDue === null ? <Link className="block text-sm underline" prefetch={false} href={{ query: { ...navigationQuery, period: selected, obligations: "review" }, hash: "parties" }}>Tedarikçi vadelerini ve belgeli avansları incele</Link> : <div className="space-y-2 border-t pt-3">
        <h3 className="font-medium">Tedarikçi vadeleri ve belgeli pozisyonlar</h3>
        <p className="text-sm text-muted-foreground">Pozitif borç bakiyeli tedarikçiler. Kısmi hesaplarda yalnızca belgeye bağlı hareketler gösterilir; bağlanmamış ödemeler nedeniyle gerçek açık borç farklı olabilir. Vadesiz belgeler dahil değildir.</p>
        {supplierDue.limited && <p className="text-sm">Başka borçlu tedarikçiler bu örneklemin dışında.</p>}
        {!supplierDue.accounts.length && <p className="text-sm">Pozitif borç bakiyeli tedarikçi yok.</p>}
        {supplierDue.accounts.map(account => <div key={account.supplierId} className="flex flex-wrap justify-between gap-2 rounded-lg border p-2 text-sm">
          <Link className="underline" href={`/suppliers/${encodeURIComponent(account.supplierId)}`}>{account.name}</Link>
          <span>{account.consistent ? `Geciken: ${money(account.overdue)} · Yaklaşan: ${money(account.due)}` : `Kısmi · Belgeye bağlı geciken: ${money(account.documentedOverdue)} · yaklaşan: ${money(account.documentedDue)} · güvenli geciken: ${money(account.overdue)} · güvenli yaklaşan: ${money(account.due)} · doğrulanamayan bakiye: ${money(account.unreconciled)}`}</span>
        </div>)}
        {supplierDue.positions.filter(row => row.amount.gt(0) || row.inconsistent > 0).map(row => <p key={`${row.side}:${row.kind}`} className="text-sm">
          {row.side === "supplier" ? "Tedarikçi" : "Müşteri"} · {row.kind === "ORDER_ADVANCE" ? "sipariş avansı" : row.kind === "EXCESS" ? "fazla ödeme" : "iade pozisyonu"}: {money(row.amount)}
          {row.inconsistent > 0 && ` · ${row.inconsistent} tutarsız pozisyon toplama alınmadı`}
        </p>)}
        <p className="text-sm text-muted-foreground">Açık pozisyonlar mahsup ve ters kayıtlar düşüldükten sonraki tutardır; gelir, gider veya belge vadelerine eklenmez.</p>
        <h4 className="text-sm font-medium">Alış hacmi ve yoğunlaşma · son 90 tamamlanmış gün</h4>
        <p className="text-sm text-muted-foreground">Kayıtlı alış faturaları KDV dahil ve iadeler öncesidir. İlk 10 tedarikçi gösterilir; pay tüm kayıtlı pozitif alış hacmine göredir.</p>
        {supplierDue.volume.map(item => <div key={item.supplierId} className="flex flex-wrap justify-between gap-2 text-sm">
          <Link className="underline" href={`/suppliers/${encodeURIComponent(item.supplierId)}`}>{item.name}</Link>
          <span>{item.documents} alış · {money(item.volume)} · %{item.share.toFixed(1)} pay</span>
        </div>)}
      </div>}
    </AssistantDisclosure>
    <AssistantDisclosure id="finance" title="Finans ve nakit akışı" initialOpen={liquidityMode !== undefined || forecast !== undefined || expense !== undefined} className={panel}>
      <h2 className="text-xl font-semibold tracking-tight">Finans ve nakit akışı</h2>
      <dl className="grid gap-2 sm:grid-cols-3">
        {([["Defter kasası", liquidity.bookedCash], ["Banka", liquidity.bank], ["Bekleyen POS", liquidity.pos]] as const).map(([label, amount]) =>
          <div className="rounded-xl bg-muted/50 p-3" key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{amount === null ? "Kayıt yok" : money(amount)}</dd></div>)}
      </dl>
      <details open={liquidityMode === "review"} className="space-y-3 rounded-xl border p-3 text-sm sm:p-4">
        <summary className="cursor-pointer font-semibold">Kasa, banka ve 7/15/30 günlük nakit görünümü</summary>
        <p className="text-muted-foreground">Aktif muhasebenin kesinleşmiş bakiyeleri kullanılır; defter kasası yoksa açık kasa tahmini kullanılır, ikisi toplanmaz. Banka teyidi yerine geçmez. Bankaya aktarımı deftere geçen POS zaten banka bakiyesindedir; bekleyen 108 bakiyesi kullanılabilir nakit değildir.</p>
        {liquidityMode !== "review" ? <Link className="underline" prefetch={false} href={{ query: { ...navigationQuery, period: selected, liquidity: "review" }, hash: "finance" }}>Belgeli tahsilat ve gider senaryosunu aç</Link> : <>
          <CashPosition available={liquidity.available} reserve={reserveAmount} horizons={liquidity.horizons} />
          <div className="grid gap-3 xl:grid-cols-3">{liquidity.horizons.map(item => <article key={item.days} className="min-w-0 space-y-3 rounded-xl border p-3">
            <h3 className="font-semibold">{item.days} günlük görünüm</h3>
            <div className="space-y-2 tabular-nums">
              {([["Belgeli ödeme", item.outgoing, "bg-foreground/60"], ["Belgeli tahsilat beklentisi", item.incoming, "bg-primary"], ["Ufka düşen sabit gider tahmini", item.projectedExpense, "bg-muted-foreground/50"]] as const).map(([label, value, color]) => <div key={label}>
                <p>{label}: {money(value)}</p>
                {maximumFlow.gt(0) && value?.gt(0) && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className={`h-full rounded-full ${color}`} style={{ width: `${value.div(maximumFlow).mul(100).toNumber()}%` }} /></div>}
              </div>)}
            </div>
            <div className="space-y-1 border-t pt-2 text-xs text-muted-foreground">
              <p>Belgeli ödemeler sonrası: <strong className="text-foreground">{item.committed === null ? "Hesaplanamadı" : money(item.committed)}</strong></p>
              <p>Tahsilatlar gerçekleşirse: <strong className="text-foreground">{item.scenario === null ? "Hesaplanamadı" : money(item.scenario)}</strong></p>
              {item.budgets !== null && <div className="space-y-1">
                <p>Toplam sabit gider bütçesi: {money(item.budgets.planned)}</p>
                <p>Gerçekleşen gider: {money(item.budgets.spent)}</p>
                <p>Bu ay kalan: {money(item.budgets.current)}</p>
                <p>Sonraki ayların ihtiyat payı: {money(item.budgets.future)}. Otomatik alış sınırına tamamı dahil edilir.</p>
                {item.budgets.overrun.gt(0) && <p className="font-semibold text-destructive">Kategori bazlı bütçe aşımı: {money(item.budgets.overrun)}</p>}
              </div>}
              <p>Tahsilatlar gerçekleşirse, gider tahmini sonrası: <strong>{item.projection.conservative === null ? "Hesaplanamadı" : money(item.projection.conservative)}</strong></p>
              <p>Tahsilatsız stres (aylık ihtiyat payı dahil): <strong>{item.stress === null ? "Hesaplanamadı" : money(item.stress)}</strong></p>
              {item.stress?.lt(0) && <p className="font-semibold text-destructive">İhtiyatlı senaryoda nakit açığı: {money(item.stress.abs())}</p>}
              {!item.budgetCoverage.complete && <p role="status" className="font-medium text-destructive">Eksik aylık gider bütçesi: {item.budgetCoverage.missingMonths.join(", ") || "Kapsam doğrulanamadı"}. Otomatik alış kapasitesi hesaplanmadı.</p>}
              {liquidity.incomplete && <p className="font-medium text-destructive">Ödeme kapsamı eksik; gösterilen senaryolar kısmi hesaplamadır.</p>}
            </div>
          </article>)}</div>
          <p>Ödeme tarihi bilinmeyen giderler ayrı gösterilir. Her iki gider senaryosunda kalan aylık sabit gider bütçesinin tamamı dikkate alınır. Aylık bütçe kaydı bütün giderlerin tanımlandığını garanti etmez. Kayıtlı giderler bütçeden düşülür. Vadesiz ve kapsam dışı belgeler bu toplamlarda yoktur; tahsilat garantisi değildir.</p>
        </>}
        {liquidity.incomplete && <p>Ödeme kapsamı eksik: uzlaştırılamayan veya örneklem dışındaki tedarikçi bakiyelerini ayrıca kontrol edin.</p>}
      </details>
      <p className="text-sm">Açık kasada beklenen nakit: <strong>{cash === null ? "Açık kasa yok" : money(cash)}</strong></p>
      <p className="text-sm text-muted-foreground">Beklenen kasa nakdi fiziksel sayım değildir ve kartı içermez.</p>
      {expense !== "review" ? <Link className="block text-sm underline" prefetch={false} href={{ query: { ...navigationQuery, period: selected, expense: "review" } }}>Dünkü gider sapmasını incele</Link>
        : expenseIncrease ? <p className="rounded-lg bg-muted p-3 text-sm">{expenseIncrease.day} · {expenseIncrease.category}: {money(expenseIncrease.actual)}; önceki {expenseIncrease.days} takvim gününün ortancası {money(expenseIncrease.baseline)}. Sabit bütçeli giderler dahil değildir. Bu uyarı tek başına hata kanıtı değildir.</p>
        : <p className="text-sm text-muted-foreground">Gider artışı sinyali yok veya güvenilir karşılaştırma için yeterli kayıt yok.</p>}
      {forecast !== "cash" ? <Link className="text-sm underline" href={{ query: { ...navigationQuery,
        period: selected, forecast: "cash",
      } }}>Birleşik nakit senaryolarını aç</Link> : <div className="space-y-2 rounded-lg bg-muted p-3 text-sm">
        <p>Bugünkü kasa ve banka tabanına, belgeli vadeler, kalan tekrarlayan sabit gider bütçesi ve yarından itibaren beklenen işletme hareketi eklenir. Geçmiş seri {projection?.observedDays ?? 0} tamamlanmış günün nakit satış, iade ve sabit bütçeli olmayan gider kayıtlarını kapsar. {projection && `${projection.recordedDays} gün hareket kaydı, ${projection.zeroFilledDays} gün uygun hareket kaydı yok (sıfırla dolduruldu; faaliyet olmadığı doğrulanmadı). Tahmin başlangıcı ${projection.forecastStart}.`}</p>
        <p>Düşük / temel / yüksek senaryolarda model seçiminden ayrılan geçmiş doğrulama pencerelerinin en büyük mutlak hata bandı (olasılık aralığı değildir) ve belgeli alacakların sırasıyla %0 / %50 / %100 tahsil edileceği varsayılır. Kart tahsilatı, belgelenmemiş borçlar, transferler ve yeni satın almalar dahil değildir; bu bir alım limiti değildir.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {liquidity.horizons.map(item => {
            const operating = projection?.horizons.find(row => row.days === item.days)?.result ?? null;
            const combined = combineCashFlowScenario({
              ...item, operating, available: liquidity.available, incomplete: liquidity.incomplete,
            });
            return <div key={item.days} className="rounded-lg border bg-card p-2">
              <p className="font-medium">{item.days} gün sonu</p>
              {combined ? <dl>
                <div><dt className="inline">Düşük: </dt><dd className="inline">{money(combined.low)}</dd></div>
                <div><dt className="inline">Temel: </dt><dd className="inline">{money(combined.base)}</dd></div>
                <div><dt className="inline">Yüksek: </dt><dd className="inline">{money(combined.high)}</dd></div>
                {operating && <div className="mt-2 text-xs text-muted-foreground">Model: {operating.method} · {operating.evidence.evaluationWindows} doğrulama penceresi ({operating.evidence.independentEvaluationWindows} örtüşmeyen dönem) · Ortalama mutlak hata {money(new Decimal(operating.error))} · İmzalı sapma {money(new Decimal(operating.evidence.meanSignedError))}. Az sayıda örtüşmeyen dönem düşük kanıttır.</div>}
              </dl> : <p>{!operating ? "Yetersiz geçmiş" : "Bakiye, vade veya sabit gider kapsamı eksik"}</p>}
            </div>;
          })}
        </div>
      </div>}
    </AssistantDisclosure>
    <AssistantDisclosure id="profitability" title="Kârlılık" initialOpen={margin !== undefined || scenarioProduct !== undefined} className={panel}>
      <h2 className="font-semibold">Ürün kârlılığı</h2>
      <div className="flex flex-wrap gap-3 text-sm">
        <Link className="underline" prefetch={false} aria-current={margin === "review" ? "true" : undefined} href={{ query: { ...navigationQuery, period: selected, margin: "review" }, hash: "profitability" }}>Düşük marj ve eksik maliyet</Link>
        <Link className="underline" prefetch={false} aria-current={margin === "profit" ? "true" : undefined} href={{ query: { ...navigationQuery, period: selected, margin: "profit" }, hash: "profitability" }}>En çok brüt kâr getirenler</Link>
      </div>
      {marginReview !== null && <>
        <p className="text-sm text-muted-foreground">{margin === "profit" ? "Pozitif brüt kâr ve bilinen maliyet; ilk 15 sonuç." : "Zarar, eksik maliyet veya pozitif net satışta %10 altı marj; ilk 15 sonuç."} Satış ve iade satırları kendi kayıt tarihlerinde, KDV hariç ve geçmiş maliyetlerle hesaplanır. Fiş yuvarlamaları nedeniyle muhasebe toplamından farklı olabilir.</p>
        {!marginReview.length && <p className="text-sm">Bu dönemde ölçütlere uyan ürün yok.</p>}
        {marginReview.map(row => <div key={row.id} className="flex flex-wrap justify-between gap-2 border-t py-2 text-sm">
          <Link className="underline" href={`/products/${row.id}`}>{row.name}</Link>
          <span>{row.grossProfit ? `Brüt kâr: ${money(row.grossProfit)} · Marj: %${row.marginPercent?.toFixed(1) ?? "—"}` : "Maliyet bilinmiyor"}</span>
        </div>)}
      </>}
      {scenarioRows.length > 0 && <details open={scenarioProduct !== undefined} className="space-y-2 rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">Fiyat ve maliyet senaryosu</summary>
        <p className="text-muted-foreground">Seçili dönemin satış ve maliyeti başlangıç noktasıdır. Miktar değişimi bir varsayımdır; fiyatın talebe etkisi tahmin edilmez ve hiçbir kayıt değiştirilmez.</p>
        <form action="#profitability" className="flex flex-wrap items-end gap-2">
          {planningFields}
          <input type="hidden" name="period" value={selected} />
          <input type="hidden" name="margin" value={margin === "profit" ? "profit" : "review"} />
          <label className="min-w-0 max-w-full">Ürün<select name="product" defaultValue={basis?.id} className="block max-w-full rounded border bg-background p-2">
            {scenarioRows.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></label>
          <label>Net fiyat değişimi (%)<input className="block w-28 rounded border bg-background p-2" name="price" type="number" step="0.01" min={-100} max={100} defaultValue={scenario && typeof price === "string" ? price : "0"} required /></label>
          <label>Maliyet değişimi (%)<input className="block w-28 rounded border bg-background p-2" name="cost" type="number" step="0.01" min={-100} max={100} defaultValue={scenario && typeof cost === "string" ? cost : "0"} required /></label>
          <label>Satış miktarı değişimi (%)<input className="block w-28 rounded border bg-background p-2" name="volume" type="number" step="0.01" min={-100} max={100} defaultValue={scenario && typeof volume === "string" ? volume : "0"} required /></label>
          <button className="rounded border px-3 py-2">Senaryoyu hesapla</button>
        </form>
        {scenario ? <p role="status">Net gelir: {money(scenario.revenue)} · Brüt kâr: {money(scenario.profit)} · Kâr değişimi: {money(scenario.change)}{scenario.margin === null ? "" : ` · Marj: %${scenario.margin.toFixed(1)}`}.</p>
          : scenarioProduct !== undefined && <p role="status">Senaryo hesaplanamadı. Listeden bir ürün ve −100 ile 100 arasında geçerli değişimler seçin.</p>}
        {scenario?.targetVolumePercent != null && <p>Önceki brüt kârı korumak için önceki miktarın yaklaşık %{scenario.targetVolumePercent.toFixed(1)}’i satılmalı. Sabit gider ve kampanya maliyeti dahil değildir.</p>}
      </details>}
    </AssistantDisclosure>
    <section id="recommendations" className={panel}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold tracking-tight">Görev merkezi</h2>
        <a href="#calendar" className="inline-flex min-h-10 items-center rounded-xl border px-3 text-sm font-medium hover:bg-muted">Yaklaşan işler</a>
      </header>
      {recommendationMemory === null ? <Link className="text-sm underline" prefetch={false} href={{
        query: { ...navigationQuery, period: selected, memory: "review" }, hash: "recommendations",
      }}>Öneri kararlarını incele</Link> : <details open className="space-y-2 rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">Son kararlarım</summary>
        {!recommendationMemory.length && <p>Kayıtlı karar yok.</p>}
        {recommendationMemory.map(item => {
          const current = liveRecommendations.get(item.fingerprint);
          const rule = item.fingerprint.split(":").slice(0, 2).join(":");
          const verifiedClear = ((rule === "stock:threshold" || rule === "stock:empty") && data.stock.activeProductCount > 0 && data.stock.lowStockCount === 0)
            || (rule === "purchase:late" && data.lateOrders === 0)
            || (rule === "cash:count-difference" && data.cashClosures > 0 && data.cashDifferences === 0)
            || (rule === "customer:credit-limit" && data.credit?.count === 0);
          const observation = compareRecommendationObservation(item.snapshot ?? item, selected, data.range, current?.evidence, verifiedClear);
          const observationLabel = {
            "different-scope": "Karar anındaki dönemle aynı kapsam değil; karşılaştırılmadı.",
            "resolved": "Güncel kayıtlarda sorun artık gözlenmiyor; bu, önerinin uygulandığını kanıtlamaz.",
            "unverified": "Kural şu an gösterilmiyor; mevcut veriyle çözüm doğrulanmadı.",
            "observed": "Kural hâlâ gözleniyor.",
            "same-evidence": "Kural aynı kanıtla gözleniyor.",
            "changed-evidence": "Kural sürüyor; dayandığı veri değişti.",
          }[observation];
          return <div key={item.key} className="border-t pt-2">
            <p><strong>{item.snapshot?.title ?? recommendationTitle(item.fingerprint)}</strong> · {item.status === "ACCEPTED" ? "Takipte" : item.status === "READ" ? "Okundu" : item.status === "SNOOZED" ? "Ertelendi" : "Reddedildi"} · {item.updatedAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</p>
            <p className="text-muted-foreground">Karar anında: {item.snapshot
              ? [item.snapshot.reason, item.snapshot.impact].filter(Boolean).join(" · ")
              : "Ölçüm kaydedilmemiş."}</p>
            {item.snapshot?.dismissalReason && <p className="break-words text-muted-foreground">Ret gerekçesi: {item.snapshot.dismissalReason}</p>}
            <p className="text-muted-foreground">Güncel: {observationLabel}
              {current && observation !== "different-scope" && ` ${[current.reason, current.impact].filter(Boolean).join(" · ")}`}</p>
          </div>;
        })}
        <h3 className="font-medium">Asistandan açılan ve kaydedilen taslaklar</h3>
        {!ordersFollowUp?.length && <p>Asistan planıyla ilişkilendirilmiş kayıtlı taslak yok.</p>}
        {ordersFollowUp?.map(order => <article key={order.id} className="border-t py-2">
          <Link className="underline" href={"/purchases/orders?" + new URLSearchParams({ q: order.reference })}>{order.reference}</Link> · {order.supplier.name} ·
          {" "}{({ DRAFT: "Taslak", APPROVED: "Onaylandı", PARTIAL: "Kısmi teslim", RECEIVED: "Teslim edildi", CANCELLED: "İptal" })[order.status]}
          {" "}· {order._count.receipts} teslim faturası, {order.receivedLines}/{order.lines.length} kalemde teslim · {order.edited ? "Miktarlar taslakta değiştirildi" : "Planla aynı miktarlar"}.
          <ul className="mt-1 list-inside list-disc">{order.lines.map(line => <li key={line.productId}>
            {line.product.name}: öneri {order.proposed.find(item => item.productId === line.productId)?.quantity ?? "—"} · sipariş {line.quantity.toString()} · teslim {line.received.toString()} temel birim
          </li>)}</ul>
          {order.proposed.filter(item => !order.lines.some(line => line.productId === item.productId)).length > 0 && <p>Bazı önerilen kalemler taslaktan çıkarılmış.</p>}
        </article>)}
        <p className="text-muted-foreground">Teslim kaydı satış etkisini veya önerinin başarısını kanıtlamaz.</p>
      </details>}
      {!recommendations.length && <p className="text-sm text-muted-foreground">Gösterilecek açık uyarı yok.</p>}
      {recommendations.map(item => {
        const guidance = recommendationReviewGuidance(item);
        return <article key={item.id} className="rounded-xl border bg-background/50 p-3 text-sm sm:p-4">
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">{item.category} · {item.priority === 4 ? "Kritik" : item.priority === 3 ? "Yüksek" : item.priority === 2 ? "Orta" : "Düşük"}</p>
        <Link className="font-semibold underline underline-offset-4" href={item.destination}>{item.label}</Link>
        {item.read && <span className="ml-2 text-muted-foreground">Okundu</span>}
        {item.accepted && <span className="ml-2 text-muted-foreground">Takipte</span>}
        <p className="mt-1 text-muted-foreground">{item.reason}</p>
        <p className="mt-1 text-xs text-muted-foreground">Aciliyet: {guidance.urgency} · Kanıt güveni: {guidance.confidence}</p>
         {item.impact && <p className="mt-2 font-medium">{item.impact}</p>}
        <details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">Nasıl hesaplandı?</summary><p>{item.method}</p></details>
        <form action={updateRecommendationState} className="mt-3 flex flex-wrap gap-1.5 [&_button]:min-h-10 [&_button]:rounded-lg [&_button:hover]:bg-muted">
          {planningFields}
          {sectionFields}
          <input type="hidden" name="period" value={selected} />
          <input type="hidden" name="recommendation" value={item.id} />
          <input type="hidden" name="evidence" value={item.evidence} />
          {!item.read && !item.accepted && <button className="rounded border px-2 py-1" name="status" value="READ">Okundu işaretle</button>}
          {!item.accepted && <button className="rounded border px-2 py-1" name="status" value="ACCEPTED">Takibe al</button>}
          <div className="flex items-center gap-1">
            <select aria-label="Erteleme süresi" name="snoozeDays" className="min-h-10 rounded border bg-background px-2">
              <option value="1">1 gün</option><option value="3">3 gün</option><option value="7">7 gün</option>
            </select>
            <button type="submit" className="rounded border px-2 py-1" name="status" value="SNOOZED">Ertele</button>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <input aria-label="Ret gerekçesi (isteğe bağlı)" name="dismissalReason" maxLength={240} placeholder="Ret gerekçesi (isteğe bağlı)" className="min-h-10 min-w-0 rounded border bg-background px-2" />
            <button type="submit" className="rounded border px-2 py-1" name="status" value="DISMISSED">Reddet</button>
          </div>
        </form>
      </article>;
      })}
    </section>
    <AssistantDisclosure id="stock-intelligence" title="Stok analizi" initialOpen={capitalMode !== undefined || hold !== undefined || demand !== undefined || stockQuery !== undefined || catalog !== undefined} className={panel}>
      <h2 className="text-xl font-semibold tracking-tight">Stok zekâsı</h2>
      <details open={capitalOverview !== null} className="space-y-3 rounded-xl border p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Mağaza geneli ABC analizi</summary>
        <form action="/smart-assistant#stock-intelligence">
          {planningFields}
          <input type="hidden" name="period" value={selected} />
          <button name="capital" value="review" className="min-h-11 rounded border px-3">ABC dağılımını hesapla</button>
        </form>
        {capitalOverview && <>
          <p>Aktif ürünlerin pozitif kayıtlı stok değerleri; önceki birikimli pay %80 ve %95 eşiklerine göre sınıflandırılır. Eksik veya tutarsız değerler toplam dışında tutulur. Bu tutar atıl sermaye tahmini değildir.</p>
          <dl className="grid gap-2 sm:grid-cols-3">
            {capitalOverview.map(item => <div key={item.bucket} className="min-w-0 rounded border p-3 [overflow-wrap:anywhere]">
              <dt>{item.bucket === "UNKNOWN" ? "Eksik / tutarsız" : item.bucket === "ZERO" ? "Sıfır değer" : `ABC ${item.bucket}`}</dt>
              <dd>{item.products} ürün</dd>
              <dd>{item.bucket === "UNKNOWN" ? "Ölçülmedi" : money(item.value)}</dd>
            </div>)}
          </dl>
          {!capitalOverview.length && <p>Aktif ürün bulunamadı.</p>}
          {financialAbc && capitalOverview.length > 0 && <section className="space-y-3">
            <p>Son 60 tamamlanmış günün satış ve iade kalemlerinden, KDV hariç. Ciro ve brüt kâr ayrı sıralanır. Yalnızca pozitif tutarlar ABC payına girer; eksik maliyet kâr olarak ölçülmez.</p>
            <FinancialAbc title="Net ciro ABC" rows={financialAbc.revenue} />
            <FinancialAbc title="Brüt kâr ABC" rows={financialAbc.grossProfit} />
          </section>}
          {capitalMatrix && <section className="space-y-2">
            <h3 className="font-semibold">ABC / XYZ — kayıtlı satış hareketi</h3>
            <p>Son 60 tamamlanmış gün. X: CV ≤ 0,5; Y: CV ≤ 1; Z: CV &gt; 1. Yeni ürünler, iadeli dönemler ve sıfır satışta XYZ ölçülmez. Stoksuz günler düzeltilmediği için bu bir talep tahmini değildir. Fazla stok ve satışsız stok tutarları inceleme adaylarıdır, kesin atıl sermaye değildir.</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {capitalMatrix.map(cell => <div key={`${cell.abc}-${cell.xyz}`} className="min-w-0 rounded border p-3 [overflow-wrap:anywhere]">
                <p className="font-semibold">{cell.abc} / {cell.xyz === "UNKNOWN" ? "Ölçülmedi" : cell.xyz}</p>
                <p>{cell.products} ürün · {money(cell.value)}</p>
                <p>60 günlük satış üzeri: {money(cell.excess)}</p>
                <p>Satışsız stok adayı: {money(cell.idle)}</p>
              </div>)}
            </div>
          </section>}

        </>}
      </details>
      <details open={catalogPage !== null} className="space-y-3 rounded-xl border p-3 text-sm sm:p-4">
        <summary className="cursor-pointer font-semibold">Tüm aktif kataloğu değerlendir</summary>
        <form action="/smart-assistant#stock-intelligence" className="flex flex-wrap gap-2">
          <input type="hidden" name="catalog" value="1" />
          <input type="hidden" name="period" value={selected} />
          {planningFields}
          <input aria-label="Katalog ürün filtresi" name="catalogFilter" maxLength={60} defaultValue={catalogTerm} className="rounded border bg-background px-2 py-1" />
          <button className="rounded border px-3 py-1">Katalog grubunu hesapla</button>
        </form>
        {catalogResult && <>
          <p className="text-muted-foreground">Grup {catalogPage} · İstek başına en fazla altı ürün. Stoksuz günler tahminde sıfır satış sayılmaz. Ölçülemeyen ürün atlanmaz, veri eksikliği gösterilir.</p>
          {!catalogResult.rows.length && <p>Bu grupta ürün yok.</p>}
          {catalogResult.rows.map(row => <article key={row.product.id} className="space-y-2 border-t py-3 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-start justify-between gap-2"><Link href={`/products/${row.product.id}`} className="font-semibold underline underline-offset-4">{row.product.name}</Link>
              <span className={`rounded-lg px-2 py-1 text-xs font-medium ${row.critical ? "bg-primary/10 text-primary" : "bg-muted"}`}>{row.decision}</span></div>
            <dl className="grid gap-1.5 rounded-lg bg-muted/50 p-2 text-xs tabular-nums sm:grid-cols-3">
              <div><dt className="text-muted-foreground">Mevcut stok</dt><dd className="font-semibold">{row.product.inventory?.quantity.toString() ?? "Kayıt yok"}</dd></div>
              <div><dt className="text-muted-foreground">Tedarik süresinde beklenen</dt><dd className="font-semibold">{row.pendingInHorizon}</dd></div>
              <div><dt className="text-muted-foreground">Stok karşılama</dt><dd className="font-semibold">{row.cover === null ? "Bilinmiyor" : row.cover.toFixed(1) + " gün"}</dd></div>
            </dl>
            {row.demand?.forecast && <p className="text-xs text-muted-foreground">{row.demand.forecast.horizons.map(item => `${item.days}g: ${item.expected}`).join(" · ")} temel birim · Son 7 stoklu gözlem (bağımsız doğrulama): tahmin {row.demand.forecast.validation.expected}, gerçekleşen {row.demand.forecast.validation.observed} · Mutlak hata {row.demand.forecast.error}/gün · Güven: {({HIGH:"Yüksek",MEDIUM:"Orta",LOW:"Düşük"})[row.demand.forecast.evidence.quality]}</p>}
            {row.replenishment && <p className="text-xs text-muted-foreground">
              Varsayım · Ekonomik sipariş miktarı: {row.replenishment.economicOrder ?? "hesaplanamadı (pozitif talep ve kayıtlı maliyet gerekli)"} · Dinamik güvenlik stoğu: {row.replenishment.safetyStock ?? "hesaplanamadı (tedarik süresi gerekli)"}.
              Miktarlar temel birimdedir. Senaryo sipariş başına {replenishmentAssumptions.orderCost} TL, yıllık %{Number(replenishmentAssumptions.annualHoldingRate) * 100} elde tutma maliyeti ve %{replenishmentAssumptions.serviceLevel} hizmet seviyesi varsayar; taslak miktarını değiştirmez.
            </p>}
            {row.packageOptions.length > 0 && <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">Koli / paket alternatifleri</summary>
              <ul>{row.packageOptions.map(option => <li key={option.id}>
                {option.name}: {option.count} paket · {option.quantity} temel birim
              </li>)}</ul>
              <p>Paket yuvarlaması taslağa veya bütçeye otomatik uygulanmaz.</p>
            </details>}
          </article>)}
          <nav aria-label="Katalog grupları" className="flex gap-3">
            {[...(catalogPage! > 1 ? [catalogPage! - 1] : []), ...(catalogResult.hasNext ? [catalogPage! + 1] : [])].map(next =>
              <Link className="underline" prefetch={false} key={next} href={{ query: { ...navigationQuery, period: selected,
                catalog: next, catalogFilter: catalogTerm }, hash: "stock-intelligence" }}>
                {next < catalogPage! ? "Önceki grup" : "Sonraki grup"}
              </Link>)}
          </nav>
          {catalogPlan && <a className="underline" href="#inventory">Bu grubun satın alma alternatiflerini aç</a>}
        </>}
      </details>
      <form action="#stock-intelligence" className="flex flex-wrap items-end gap-2 text-sm" role="search">
          {planningFields}
        <input type="hidden" name="period" value={selected} />
        <label>Katalogda ürün ara<input name="stockQuery" defaultValue={catalogQuery} maxLength={60} className="block rounded border bg-background p-2" /></label>
        <button className="rounded border px-3 py-2">Ürün bul</button>
      </form>
      {catalogMatches && catalogMatches.length > 20 && <p className="text-sm text-muted-foreground">İlk 20 ürün gösteriliyor; aramayı daraltarak diğer ürünlere ulaşabilirsiniz.</p>}
      {demandChoices.length ? <>
        <form action="#stock-intelligence" className="flex flex-wrap items-end gap-2 text-sm">
          {planningFields}
          <input type="hidden" name="period" value={selected} />
          {catalogQuery && <input type="hidden" name="stockQuery" value={catalogQuery} />}
          <label className="min-w-0 max-w-full">{catalogMatches ? "Katalog ürünü" : "Kritik ürün"}
            <select name="demand" defaultValue={selectedDemand?.id} className="block max-w-full rounded-lg border bg-background p-2">
              {demandChoices.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
            </select>
          </label>
          <button className="rounded-lg border px-3 py-2">Talep tahminini hesapla</button>
        </form>
        {demand !== undefined && !demandResult && <p className="text-sm text-muted-foreground">Bu ürün seçilemedi veya stok hareketlerinin kesintisizliği doğrulanamadı.</p>}
        {selectedDemand && <div className="rounded-lg border p-3 text-sm">
          {capitalClass ? <>
            <p><strong>Sermaye ABC: {capitalClass.class}{demandResult?.forecast ? ` · Talep XYZ: ${demandResult.forecast.variabilityClass}` : ""}</strong> · Bağlı sermaye: {money(capitalClass.value)}.</p>
            <p className="text-muted-foreground">{capitalClass.products} kayıtlı, pozitif değerli aktif üründe stok sermayesinin %{capitalClass.share.toFixed(1)}’i. ABC, büyükten küçüğe önceki birikimli payın %80 ve %95 eşiklerine göre hesaplandı.</p>
          </> : <p className="text-muted-foreground">Sermaye ABC için ürünün pozitif kayıtlı stok değeri gerekli.</p>}
          {demandResult?.forecast && <p className="text-muted-foreground">Talep XYZ: {demandResult.forecast.variabilityClass} · Stoklu günlerde değişkenlik katsayısı {demandResult.forecast.variability} (standart sapma / ortalama; X ≤ 0,50, Y ≤ 1, Z &gt; 1).</p>}
        </div>}
        {demandResult && <div className="space-y-2 text-sm">
          <p><strong>{demandResult.product.name}</strong> · Son 90 tamamlanmış gün içinde {demandResult.observed} gün değerlendirildi; {demandResult.covered} günün tamamında stok vardı. Stoksuz günler sıfır talep olarak işlenmedi.</p>
          {demandResult.forecast ? <>
            <p className="text-muted-foreground">{demandResult.forecast.method} · Model seçiminden ayrılan son 7 stoklu gözlemin ortalama mutlak hatası: {demandResult.forecast.error} temel birim. Tahmin stok erişiminin devam ettiği varsayımına dayanır; aralık garanti değildir.</p>
            <p className="rounded border p-2">Tahmin kanıtı: <strong>{({HIGH:"Yüksek",MEDIUM:"Orta",LOW:"Düşük"})[demandResult.forecast.evidence.quality]}</strong> · Gerçek talebe göre mutlak hata (WAPE): {demandResult.forecast.evidence.holdoutWape === null ? "hesaplanamadı (sıfır gerçekleşen)" : `%${demandResult.forecast.evidence.holdoutWape}`} · İmzalı sapma: {demandResult.forecast.evidence.holdoutBias === null ? "hesaplanamadı" : `%${demandResult.forecast.evidence.holdoutBias}`} (pozitif: fazla tahmin). {demandResult.forecast.evidence.quality === "LOW" && "Bu modelden sipariş miktarı önerilmez."} Son 7 gözlem kısa bir doğrulama örneğidir; geçmişe sonradan işlenen iadeler seriyi değiştirebilir.</p>
            {withoutReceipts?.lte(30) && demandDaily && currentQuantity && <p>Hiç teslimat gelmez ve kayıtlı hız sürerse stok yaklaşık {withoutReceipts.toFixed(1)} gün yeter. Önümüzdeki 7 günde karşılanamayabilecek talep: {Decimal.max(0, demandDaily.mul(7).minus(currentQuantity.toString())).toFixed(3)} temel birim. Bu gerçekleşmiş satış kaybı değildir.</p>}
            <dl className="grid gap-2 sm:grid-cols-3">
              {demandResult.forecast.horizons.map(row => <div key={row.days} className="rounded-lg border p-3">
                <dt>{row.days} gün</dt><dd className="font-semibold">{row.expected} temel birim</dd><dd className="text-muted-foreground">{row.low}–{row.high} tahmin bandı</dd><dd className="text-xs text-muted-foreground">{demandResult.forecast?.evidence.horizonBands.find(band => band.days === row.days)?.method === "ROLLING_FULL_WINDOW" ? "Tam dönem geçmiş pencereleri" : "Kısa pencereden ölçeklenen hata"} · {demandResult.forecast?.evidence.horizonBands.find(band => band.days === row.days)?.samples ?? 0} geçmiş örnek (örtüşebilir ve seçim dönemini içerebilir); olasılık aralığı değildir.</dd>
              </div>)}
            </dl>
            {demandResult.forecast.weekdayProfile && <details>
              <summary>Haftanın günlerine göre talep endeksi</summary>
              <p className="text-muted-foreground">Stoklu günlerin genel günlük ortalaması 100.</p>
              <dl className="grid gap-2 sm:grid-cols-3">
                {demandResult.forecast.weekdayProfile.map(row => <div key={row.weekday}>
                  <dt>{weekdayNames[row.weekday]}</dt><dd>{row.index} · {row.days} stoklu gün</dd>
                </div>)}
              </dl>
            </details>}
          </> : <p className="text-muted-foreground">En az 21 doğrulanmış stoklu gün ve birim uyumlu satış verisi olmadan tahmin gösterilmez.</p>}
          {demandResult.monthlyProfile && <details>
            <summary>Aylık talep endeksi</summary>
            <p className="text-muted-foreground">{demandResult.monthlyProfile.observedDays} stoklu günün ortalaması 100. Yalnızca en az 14 stoklu gözlem içeren aylar gösterilir. Bu geçmiş karşılaştırmasıdır; sonraki yıl için mevsimsellik tahmini değildir.</p>
            <dl className="grid gap-2 sm:grid-cols-3">
              {demandResult.monthlyProfile.months.map(row => <div key={row.month}>
                <dt>{row.month}</dt><dd>{row.index} · {row.days} stoklu gün</dd>
              </div>)}
            </dl>
          </details>}
          <DemandCalendar start={istanbulDateKey(now)} />
        </div>}
      </> : <p className="text-sm text-muted-foreground">{catalogMatches ? "Aramaya uyan aktif ürün yok." : "İncelenecek kritik ürün yok."}</p>}
      {excessReview === null ? <Link className="text-sm underline" prefetch={false} href={{
        query: { ...navigationQuery, period: selected, hold: "review" }, hash: "stock-intelligence",
      }}>Yeni siparişten önce incelenecek stokları göster</Link> : <div className="space-y-2 border-t pt-3">
        <h3 className="text-sm font-medium">Önce mevcut stoğu inceleyin</h3>
        <p className="text-sm text-muted-foreground">Mevcut stoku ürün minimumunun en az üç katı olan ilk 12 ürün. Bu karşılaştırma talep tahmini veya kesin fazla stok teşhisi değildir.</p>
        {!excessReview.length && <p className="text-sm">Bu eşiği karşılayan kayıt yok.</p>}
        {excessWithoutConflicts?.length !== excessReview.length && <p className="text-sm">Talep ve tedarik süresine göre sipariş adayı olan ürünler bu listede gösterilmiyor.</p>}
        {excessWithoutConflicts?.map(({ product, insight, ratio, pendingQuantity }) => <article key={product.id} className="rounded border p-2 text-sm">
          <Link className="font-medium underline" href={`/products/${encodeURIComponent(product.id)}`}>{product.name}</Link>
          <p>Minimumun {ratio.toFixed(1)} katı · açık sipariş {pendingQuantity} temel birim
            {insight?.dormantDays ? ` · ${insight.dormantDays} gündür net satış kaydı yok` : ""}
            {insight?.inventoryValue != null ? ` · kayıtlı stok değeri ${money(new Decimal(insight.inventoryValue))}` : ""}.</p>
        </article>)}
      </div>}
    </AssistantDisclosure>
    <AssistantDisclosure id="inventory" title="Stok ve sipariş planı" initialOpen={riskWatch === "review" || budget !== undefined || reserve !== undefined || commitments !== undefined || cashGuard !== undefined || lead !== undefined || safety !== undefined} className={panel}>
      <header className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
        <h2 className={`${signature.editorial} text-2xl`}>Kritik stok ve sipariş planı</h2>
        <dl className="flex flex-wrap gap-x-4 gap-y-2 text-xs tabular-nums">
          <div><dt className="text-muted-foreground">KDV hariç sınır</dt><dd className="font-semibold">{invalidBudget ? "Geçersiz bütçe" : netLimit === null ? "Belirtilmedi" : money(netLimit)}</dd></div>
          <div><dt className="text-muted-foreground">Dengeli plan sonrası</dt><dd className="font-semibold">{netLimit && preferred ? money(netLimit.minus(preferred.net)) : "—"}</dd></div>
          <div><dt className="text-muted-foreground">KDV dahil sınır</dt><dd className="font-semibold">{grossLimit === null ? (cashScenario || automaticGuard ? "Hesaplanamadı" : "Uygulanmadı") : money(grossLimit)}</dd></div>
        </dl>
      </header>
      <section id="early-stock-risk" className="scroll-mt-36 space-y-3 rounded-lg border p-3 text-sm">
        <h3 className="font-semibold">Stok tükenmeden önce uyar</h3>
        <p className="text-muted-foreground">Minimumun üstündeki ürünlerden, son 30 tamamlanmış günün brüt satış/stok oranına göre en fazla 40 aday incelenir. Yalnızca yeterli doğrulanmış talep ve tarihli teslimatlarla, tedarik süresi içinde stok açığı tahmin edilir. Sipariş veya bütçe onayı değildir.</p>
        <form action="#early-stock-risk" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="period" value={selected} />
          <input type="hidden" name="riskWatch" value="review" />
          {planningFields}
          {Object.entries(sectionQuery).filter(([key]) => key !== "riskWatch" && key !== "watchLead").map(([key, value]) => <input key={key} name={key} value={value} type="hidden" />)}
          <label>Tahmini tedarik süresi (gün, 1–30)<input className="mt-1 block min-h-11 w-full rounded border bg-background p-2" name="watchLead" type="number" min={1} max={30} required defaultValue={riskLead !== undefined && Number.isInteger(riskLead) ? riskLead : undefined} /></label>
          <button className="min-h-11 rounded border px-3 font-medium">Erken stok riskini tara</button>
        </form>
        {proactiveStock?.status === "LEAD_REQUIRED" && <p role="status">Önce tedarik süresini girin; varsayılan süre uydurulmaz.</p>}
        {proactiveStock?.status === "LEAD_OUT_OF_RANGE" && <p role="status">Erken stok taraması için 1–30 tam gün girin.</p>}
        {proactiveStock?.status === "READY" && <>
          <p role="status"><strong>{proactiveStock.rows.length} risk adayı</strong> · {proactiveStock.eligible} uygun ürün; {proactiveStock.evaluated} tarandı, {proactiveStock.checked} tahmin ve teslimat kontrolünden geçti. {proactiveStock.eligible > proactiveStock.limit && "40 ürün sınırı nedeniyle bu tarama tüm kataloğu kapsamaz."}</p>
          <p className="text-xs text-muted-foreground">Kapsam dışı: tutarsız geçmiş {proactiveStock.excluded.invalidHistory} · yetersiz geçmiş {proactiveStock.excluded.insufficientHistory} · pozitif tahmin yok {proactiveStock.excluded.noPositiveDemand} · düşük tahmin güveni {proactiveStock.excluded.lowConfidence} · belirsiz teslimat {proactiveStock.excluded.uncertainReceipts}. Teslimatın kayıtlı günün başında gerçekleştiği ve tahmini günlük hızın sabit kaldığı varsayılır.</p>
          {!proactiveStock.rows.length && <p>İncelenen ve doğrulanabilen örneklemde risk adayı yok; bütün stokların güvende olduğu anlamına gelmez.</p>}
          {proactiveStock.rows.map(row => <article key={row.id} className="space-y-1 border-t pt-2 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap justify-between gap-2"><Link prefetch={false} className="font-semibold underline" href={`/products/${encodeURIComponent(row.id)}`}>{row.name}</Link><span className="font-medium">{row.action === "EXPEDITE" ? "Teslimatı erkene almayı incele" : "Alım ihtiyacını incele"}</span></div>
            <p>Yaklaşık {row.firstShortageDays} gün sonra stok açığı · en yüksek tahmini açık {row.peakShortfall} temel birim · mevcut {row.quantity}, günlük tahmin {row.daily} ({row.quality === "HIGH" ? "yüksek" : "orta"} kanıt, {row.covered} stoklu gün).</p>
            <p className="text-muted-foreground">Tedarik süresi içinde beklenen {row.pendingInHorizon}, sonrasında {row.pendingAfterHorizon} temel birim. <Link prefetch={false} href="/purchases/orders" className="underline">Açık siparişleri kontrol et</Link></p>
          </article>)}
        </>}
      </section>
      <p className="text-sm text-muted-foreground">En düşük stoklu en fazla 24 kritik ürün. Talep stok geçmişinden tahmin edilir. Yetersiz geçmişte kayıtlı satış ortalaması düşük güvenle kullanılabilir; tutarsız verilerde sipariş önerilmez.</p>
      <form action="#inventory" className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="period" value={selected} />
        {catalogPage !== null && <><input type="hidden" name="catalog" value={catalogPage} /><input type="hidden" name="catalogFilter" value={catalogTerm} /></>}
        <label>Tedarik süresi (gün)<input className="block rounded border bg-background p-2" name="lead" type="number" min={0} max={365} defaultValue={leadTimeDays} required /></label>
        <label>Güvenlik stoğu (temel birim)<input className="block rounded border bg-background p-2" name="safety" inputMode="decimal" maxLength={12} defaultValue={safetyStock} required /></label>
        <label>KDV hariç bütçe (TL, isteğe bağlı)<input className="block rounded border bg-background p-2" name="budget" inputMode="decimal" maxLength={16} defaultValue={validatedBudget ?? budgetInput} /></label>
        <label>Kasa rezervi (TL)<input className="block rounded border bg-background p-2" name="reserve" inputMode="decimal" maxLength={16} defaultValue={reserveAmount?.toFixed(2) ?? reserveInput} /></label>
        <label>Belgeli vadeler dışındaki ödemeler (TL)<input className="block rounded border bg-background p-2" name="commitments" inputMode="decimal" maxLength={16} defaultValue={paymentAmount?.toFixed(2) ?? paymentInput} /></label>
        <label className="flex items-center gap-2"><input type="checkbox" name="cashGuard" value="1" defaultChecked={cashScenario} /> Kasa sınırını uygula</label>
        <button className="rounded border px-3 py-2">Hesapla</button>
      </form>
      <p className="text-sm text-muted-foreground">Ek ödeme girildiğinde kasa koruması otomatik etkinleşir. Kasa senaryosu için iki nakit alanını da doldurun; başka ödeme yoksa 0 girin. Banka, kart tahsilatı ve beklenen alacaklar kullanılabilir kasa sayılmaz.</p>
      {cashScenario && <div className="rounded-lg border p-3 text-sm">
        <p>Güvenli alt sınır: geciken ve 30 gün içinde vadeli toplam: <strong>{money(knownDue ?? null)}</strong>. Bu tutarı diğer ödemelere yeniden eklemeyin.</p>
        <p>Ödeme kapsamı eksikse kasa sınırı hesaplanmaz. Diğer bilinen ödemeleri ek alana girin. Sonuç manuel kasa senaryosudur; sabit gider bütçesi otomatik düşülmez. Bilinen ek giderleri ödeme alanına dahil edin.</p>
        {grossLimit !== null && <p>Kayıtlı kasa − rezerv − belgeli ve girilen ödemeler: <strong>{money(grossLimit)}</strong> KDV dahil alış sınırı.</p>}
        {grossLimit === null && <p role="status">{liquidity.incomplete ? "Tedarikçi ödeme kapsamı eksik; kasa sınırı hesaplanmadı." : "Plan için açık kasa kaydı, geçerli rezerv ve ek ödeme tutarı gerekir."}</p>}
      </div>}
      {(lead !== undefined || safety !== undefined) && (leadTimeDays === undefined || safetyStock === undefined) &&
        <p role="status" className="text-sm">0–365 gün arasında süre ve sıfır veya pozitif bir güvenlik stoğu girin.</p>}
      {budgetInput !== "" && validatedBudget === null && <p role="status" className="text-sm">Bütçe geçersiz; bütçeli plan oluşturulmadı.</p>}
      {(invalidReserve || invalidPayment || invalidCashGuard) && <p role="status" className="text-sm">Kasa koruma bilgileri geçersiz; satın alma planı oluşturulmadı.</p>}
      {purchaseOptions && decisionPlan && <PurchaseDecisions options={purchaseOptions} plan={decisionPlan} names={names} actor={{ storeId, userId: id }} catalogScope={catalogPage !== null} />}
      {plan && !budgetInput && !cashScenario && !automaticGuard && !invalidPayment && <p className="text-sm">Bütçe uygulanmamış ihtiyaç önizlemesi: <strong>{money(plan.total)}</strong> (KDV hariç, fiyatı bilinen kalemler). Son 90 günün faturaları kullanıldı; fiyat teklifi değildir.</p>}
      {!budgetInput && !cashScenario && !automaticGuard && !invalidPayment && !!plan?.groups.length && <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {plan.groups.map(group => <div key={group.id} className="rounded-lg border p-2 text-sm">
          <dt><Link href={`/suppliers/${encodeURIComponent(group.id)}`} className="font-medium underline">{group.name}</Link></dt>
          <dd>{group.count} kalem · {money(group.total)} tahmini</dd>
        </div>)}
      </dl>}
      {!rows.length && <p className="text-sm text-muted-foreground">Listelenecek kritik ürün yok.</p>}
      {rows.map(({ product, insight, pendingQuantity, pendingInHorizon, historyDays, sales: productSales, stockDecision, demandSource, purchaseQuantity }) => {
        const quantity = purchaseQuantity;
        const cost = plan?.lines.find(line => line.productId === product.id);
        const draftLink = !budgetInput && !cashScenario && !automaticGuard && !invalidPayment && cost?.fits && quantity && quantity !== "0"
          ? `/purchases/orders?${new URLSearchParams({ product: product.id, quantity })}`
          : null;
        return <article className="grid gap-2 border-t py-3 text-sm [overflow-wrap:anywhere] lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" key={product.id}>
          <div><Link className="font-semibold underline underline-offset-4" href={`/products/${product.id}`}>{product.name}</Link>
            <p className="mt-1 text-xs tabular-nums text-muted-foreground">Stok: {product.inventory?.quantity.toString() ?? "Kayıt yok"} · Açık: {pendingQuantity}</p></div>
          <div className="space-y-1">
          <p>Günlük talep: {demandSource.daily ?? "Hesaplanamadı"}</p>
          <p className="text-xs text-muted-foreground">
            {demandSource.source === "STOCK_ADJUSTED"
              ? "Stok geçmişine dayalı model tahmini"
              : demandSource.source === "RECORDED_SALES"
                ? "Düşük güven: kayıtlı satış ortalaması; gerçek talep daha yüksek olabilir."
                : "Güvenilir talep hesabı oluşturulamadı."}
          </p>
          {insight && historyDays >= 7 && <p>Son 7 gün kayıtlı net satış: {productSales.sold7} temel birim{insight.dormantDays ? ` · ${insight.dormantDays} gündür net satış yok` : ""}.</p>}
          {stockDecision?.coverDays != null && <p>Seçilen talep hesabıyla yaklaşık {stockDecision.coverDays} gün yeterli.</p>}
          {stockDecision?.targetStock != null && <p>Hedef: {stockDecision.targetStock} · Stok pozisyonu: {stockDecision.stockPosition} ({pendingInHorizon} zamanında beklenen temel birim dahil). Hedef; seçilen günlük talep × tedarik süresi + güvenlik stoğu ile ürün minimumunun büyüğüdür.</p>}
          {quantity != null && <p>Bütçe öncesi ihtiyaç: {quantity} temel birim {draftLink && <Link className="underline" href={draftLink}>Manuel taslağı incele</Link>}</p>}
          {cost && <p>{cost.price && cost.estimated !== null
            ? <><Link className="underline" href={`/suppliers/${cost.price.supplierId}`}>{cost.price.supplierName}</Link> · {money(cost.estimated)} tahmini · <time dateTime={cost.price.recordedAt.toISOString()}>{cost.price.recordedAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</time> kayıtlı alış{cost.price.costChangeAmount !== null &&
              ` · Birim maliyet değişimi: ${cost.price.costChangeAmount} TL${cost.price.costChangePercent !== null ? ` (%${cost.price.costChangePercent})` : ""}`}</>
            : "Karşılaştırılabilir güncel alış maliyeti yok; tahmini toplama katılmadı."}</p>}
          </div>
        </article>;
      })}
    </AssistantDisclosure>
    <nav aria-label="İşletme analizleri" className="flex flex-wrap gap-2">
      {([["Stok ve sipariş önerileri", "/products/analysis"], ["Açık siparişler", "/purchases/orders"], ["Satış analizi", "/insights"], ["Cari hesaplar", "/customers"], ["Kasa ve giderler", "/cash"]] as const)
        .map(([label, href]) => <Link className="rounded-lg border px-3 py-2 text-sm hover:bg-muted" key={href} href={href}>{label}</Link>)}
    </nav>
    <AssistantDisclosure id="opportunities" title="Fırsatlar ve kampanyalar" initialOpen={baskets !== undefined || campaigns !== undefined} className={panel}>
      <h2 className="font-semibold">Fırsatlar ve kampanyalar</h2>
      <div className="space-y-2 border-b pb-3 text-sm">
        <Link prefetch={false} className="underline" href={{ query: { ...navigationQuery, period: selected, hold: "review" }, hash: "stock-intelligence" }}>Kampanya adayı olabilecek stokları incele</Link>
        {" · "}<Link prefetch={false} className="underline" href={{ query: { ...navigationQuery, period: selected, margin: "profit" }, hash: "profitability" }}>İndirim, marj ve başa baş senaryosu</Link>
        {campaignResults === null ? <p><Link className="underline" prefetch={false} href={{ query: { ...navigationQuery, period: selected, campaigns: "review" }, hash: "opportunities" }}>Kampanya dönemlerinin gerçekleşen satışlarını karşılaştır</Link></p> : <>
          {!campaignResults.length && <p>Son 90 günde bitmiş ürün veya kategori kampanyası bulunamadı.</p>}
          {campaignResults.map(campaign => <article key={campaign.id} className="rounded border p-2">
            <h3 className="font-medium">{campaign.name}</h3>
            {campaign.performance === null ? <p>30 günden uzun veya geçersiz dönem karşılaştırılmaz.</p> :
              (["before", "during"] as const).map(period => {
                const result = campaign.performance?.find(row => row.period === period);
                return <p key={period}>{period === "before" ? "Önceki eşit süre" : "Kampanya dönemi"}: {result
                  ? `net satış ${money(result.revenue)} · brüt kâr ${result.profit === null ? "maliyet eksik" : money(result.profit)}`
                  : "Satış/iade hareketi yok"}</p>;
              })}
          </article>)}
          <p>Bu, kapsamdaki tüm satış ve iadelerin dönem karşılaştırmasıdır; kampanya kullanım kaydı değildir. Stok erişimi, haftanın günleri, başka indirimler ve fiyat değişiklikleri sonucu etkileyebilir.</p>
        </>}
      </div>
      {opportunities === null ? <Link className="text-sm underline" prefetch={false} href={{ query: { ...navigationQuery, period: selected, baskets: "review" }, hash: "opportunities" }}>Birlikte satılan ürünleri incele</Link> : <>
        <p className="text-sm text-muted-foreground">Son 30 tamamlanmış günde en yeni 500 iadesiz satıştan, 1–20 satırlı {opportunities.sampleSize} sepet incelendi. En az 30 sepet ve 5 ortak alışveriş gerekir. Birliktelik satış artışı veya promosyon uygunluğu kanıtı değildir.</p>
        {!opportunities.pairs.length && <p className="text-sm">{opportunities.sampleSize < 30 ? "Örneklem yetersiz." : "Eşikleri geçen ürün çifti bulunmadı."}</p>}
        {opportunities.pairs.map(pair => <article key={JSON.stringify([pair.left, pair.right])} className="rounded-lg border p-3 text-sm">
          <h3 className="font-medium">Çapraz satış veya paket adayı: {opportunities.names.get(pair.left)} / {opportunities.names.get(pair.right)}</h3>
          <p>Birlikte: {pair.count} sepet · Destek: %{(pair.support * 100).toFixed(1)} · İlk üründen ikinciye güven: %{(pair.confidence * 100).toFixed(1)} · Lift: {pair.lift.toFixed(2)}</p>
        </article>)}
      </>}
    </AssistantDisclosure>
    {settingsPanel}
  </main>;
}
