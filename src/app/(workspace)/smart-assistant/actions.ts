"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { requireRole } from "@/lib/auth-guard";
import { getAssistantOverview, overviewRecommendations } from "@/lib/smart-assistant/engine";
import { assistantPeriod, assistantPeriodFilter, resolveAssistantQuestion } from "@/lib/smart-assistant/conversation";
import { getOpenCashEstimate, getOperatingLiquidity, getTradeExposure } from "@/lib/smart-assistant/finance";
import { resolvePurchaseGuard } from "@/lib/smart-assistant/purchase-guard";
import { getDashboardStock } from "@/lib/dashboard-stock";
import { consumeRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { getAssistantSettings, parseSupplyPolicy, recommendationKey, visibleRecommendations } from "@/lib/smart-assistant/preferences";
import { getSalesByPayment } from "@/lib/smart-assistant/sales";
import { coordinatePurchasePlans, planCriticalPurchases } from "@/lib/smart-assistant/purchasing";
import { reviewOverdueCustomers } from "@/lib/smart-assistant/finance";
import { reviewSupplierObligations } from "@/lib/smart-assistant/supplier-due";
import { reviewCatalog } from "@/lib/smart-assistant/catalog";
import { getSupplierPrices } from "@/lib/supplier-prices";
import { parseDetailedQuestion } from "@/lib/smart-assistant/detailed-question";
import { getProductProfitability, summarizeCategoryProfitability, getProductMarginReview } from "@/lib/smart-assistant/profitability";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { readMoney } from "@/lib/smart-assistant/decision";
import Decimal from "decimal.js";
import { assistantDraftHref } from "@/lib/smart-assistant/draft-proof";
import { parseBusinessQuestion } from "@/lib/smart-assistant/business-question";
import { answerBusinessQuestion } from "@/lib/smart-assistant/business-answer";
import { readProactiveLead } from "@/lib/smart-assistant/proactive-stock-model";
import { formatTL as tl } from "@/lib/smart-assistant/money";
import { assistantAnalysisQueryKeys, readRecommendationDecision, recommendationDecisionEvent, type RecommendationDecisionSnapshot } from "@/lib/smart-assistant/recommendation-history";

export async function saveAssistantSettings(form: FormData) {
  const { storeId } = await requireRole(["OWNER"]);
  await requireCommercialWrite(storeId, "SMART_ASSISTANT");
  const lead = form.get("lead");
  const safety = form.get("safety");
  const { leadTimeDays, safetyStock } = parseSupplyPolicy(lead, safety);
  if ((lead !== "" || safety !== "") && (leadTimeDays === undefined || safetyStock === undefined)) {
    redirect("/smart-assistant?settings=invalid");
  }
  const rawBudget = form.get("orderBudget");
  const rawReserve = form.get("cashReserve");
  const orderBudget = readMoney(rawBudget);
  const cashReserve = readMoney(rawReserve);
  if ((rawBudget !== null && rawBudget !== "" && orderBudget === null)
      || (rawReserve !== null && rawReserve !== "" && cashReserve === null)) redirect("/smart-assistant?settings=invalid");
  const data = {
    enabled: form.get("enabled") === "on", leadTimeDays: leadTimeDays ?? null, safetyStock: safetyStock ?? null,
    ...(rawBudget === null ? {} : { orderBudget: orderBudget?.toFixed(2) ?? null }),
    ...(rawReserve === null ? {} : { cashReserve: cashReserve?.toFixed(2) ?? null }),
  };
  await prisma.smartAssistantSettings.upsert({ where: { storeId }, update: data, create: { storeId, ...data } });
  revalidatePath("/smart-assistant");
  revalidatePath("/intelligence");
  redirect("/smart-assistant?settings=saved");
}

export async function updateRecommendationState(form: FormData) {
  const { storeId, id: userId } = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(storeId, "SMART_ASSISTANT");
  const period = assistantPeriodFilter(form.get("period"));
  const recommendationId = form.get("recommendation");
  const now = new Date();
  const query = new URLSearchParams({ period });
  for (const key of ["budget", "reserve", "commitments", "cashGuard", "lead", "safety"]) {
    const values = form.getAll(key);
    if (!values.length) continue;
    const value = values[0];
    query.set(key, values.length === 1 && typeof value === "string" && value.length <= 64
      ? value : "invalid");
  }
  for (const key of assistantAnalysisQueryKeys) {
    const values = form.getAll(key);
    if (values.length === 1 && typeof values[0] === "string" && values[0].length <= 64) query.set(key, values[0]);
  }
  const back = "/smart-assistant?" + query.toString() + "#recommendations";
  const decision = readRecommendationDecision(form, now);
  if (!decision) redirect(back);
  if ((await getAssistantSettings(storeId))?.enabled === false) redirect(back);
  const overview = await getAssistantOverview(storeId, period, now);
  const item = overviewRecommendations(overview).find(candidate => candidate.id === recommendationId);
  if (!item || String(item.evidence) !== form.get("evidence")) redirect(back);
  const fingerprint = recommendationKey(item.id, period);
  const data = { status: decision.status, evidence: item.evidence, expiresAt: decision.expiresAt };
  const snapshot: RecommendationDecisionSnapshot = {
    fingerprint, status: decision.status, title: item.label, reason: item.reason,
    impact: item.impact ?? null, dismissalReason: decision.dismissalReason, evidence: item.evidence,
    range: { from: +overview.range.from, to: +overview.range.to },
  };
  await prisma.$transaction([
    prisma.smartRecommendationState.upsert({
      where: { storeId_userId_fingerprint: { storeId, userId, fingerprint } },
      update: data,
      create: { storeId, userId, fingerprint, ...data },
    }),
    prisma.auditEvent.create({
      data: { storeId, actorUserId: userId, action: recommendationDecisionEvent, details: JSON.stringify(snapshot) },
    }),
  ]);
  revalidatePath("/smart-assistant");
  revalidatePath("/intelligence");
  redirect(back);
}

export async function askAssistant(question: string, context?: unknown, scenario?: unknown) {
  const { storeId, id } = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(storeId, "SMART_ASSISTANT");
  const business = typeof question === "string" ? parseBusinessQuestion(question) : null;
  const parsed = typeof question === "string" ? resolveAssistantQuestion(question, context) : null;
  const detailed = typeof question === "string" ? parseDetailedQuestion(question) : null;
  const debtQuestion = typeof question === "string" && question.length <= 240 ? question.trim().toLocaleLowerCase("tr-TR").replace(/[?!.]$/, "") : "";
  const overdueCustomer = /^(vadesi geçmiş alacaklarım|gecikmiş müşteri borçları|vadesi geçmiş alacaklarım ne kadar)$/.test(debtQuestion);
  const overdueSupplier = /^(vadesi geçmiş tedarikçi borçlarım|vadesi geçmiş tedarikçi borçlarım ne kadar)$/.test(debtQuestion);
  if (!business && !parsed && !detailed && !overdueCustomer && !overdueSupplier) return "Bu soruyu güvenilir biçimde yanıtlayamıyorum. Hazır sorulardan birini deneyin. Kâr ve ciro ayrı hesaplanır.";
  if (parsed && "period" in parsed && parsed.period?.includes("..")) {
    const range = assistantPeriod(parsed.period, new Date());
    if (+range.from >= +range.to) return "Bu aralık için henüz gerçekleşmiş gün yok.";
  }

  const settings = await getAssistantSettings(storeId);
  if (settings?.enabled === false) return "Akıllı Asistan bu mağazada kapalı.";
  const limit = await consumeRateLimit("smart-assistant-question", `${storeId}:${id}`, 15, 60_000);
  if (!limit.allowed) return `Çok sık soru gönderdiniz. ${limit.retryAfterSeconds} saniye sonra yeniden deneyin.`;
  if (business && business !== "purchase-tomorrow") {
    const input = scenario && typeof scenario === "object" && !Array.isArray(scenario) ? scenario as Record<string, unknown> : {};
    const watchLead = readProactiveLead(input.watchLead !== undefined ? input.watchLead : input.lead !== undefined ? input.lead : settings?.leadTimeDays ?? undefined);
    return answerBusinessQuestion(business, storeId, id, new Date(), settings?.cashReserve == null ? null : new Decimal(settings.cashReserve.toString()), watchLead);
  }
  if (overdueCustomer) {
    const review = await reviewOverdueCustomers(storeId, new Date());
    const total = review.results.reduce((sum, row) => sum.plus(row.overdue.toString()), new Decimal(0));
    return `İncelenen ${review.reviewed} müşteri hesabında belgeli gecikmiş alacak ${tl(total)}. ${review.results.map(row => `${row.name}: ${tl(row.overdue)}`).join("; ")}. ${review.excluded} hesap inceleme dışında; ${review.limited ? "hesap sınırı aşıldı. " : ""}Bu tutar tüm alacakların toplamı değildir; vadesiz kayıtlar dahil değil.`;
  }
  if (overdueSupplier) {
    const review = await reviewSupplierObligations(storeId, new Date(), false);
    const valid = review.accounts.filter(row => row.consistent || row.overdue.gt(0));
    const total = valid.reduce((sum, row) => sum.plus(row.overdue.toString()), new Decimal(0));
    return `Doğrulanabilen ${valid.length} tedarikçi hesabında gecikmiş borç ${tl(total)}. ${valid.filter(row => row.overdue.gt(0)).map(row => `${row.name}: ${tl(row.overdue)}`).join("; ")}. ${review.accounts.filter(row => !row.consistent).length} hesap doğrulanamadı. ${review.limited ? "Hesap sınırı aşıldı. " : ""}Vadesiz borçlar dahil değil; tüm borçların toplamı değildir.`;
  }
  if (detailed) {
    const now = new Date();
    if (detailed.kind === "clarify") return 'Ürün veya kategori adını çift tırnak içinde belirtin. Örnek: "Süt" stok tahmini.';
    if (detailed.kind === "stock" || detailed.kind === "supplier") {
      const identities = await prisma.product.findMany({ where: { storeId, active: true, name: { equals: detailed.name, mode: "insensitive" } }, select: { id: true }, take: 2 });
      if (identities.length !== 1) return "Ürün kesin olarak belirlenemedi. Tam ürün adını kullanın veya ürün kataloğunu inceleyin.";
      const catalog = await reviewCatalog(storeId, 1, detailed.name, {}, now);
      const matches = catalog.rows.filter(row => row.product.name.toLocaleLowerCase("tr-TR") === detailed.name.toLocaleLowerCase("tr-TR"));
      if (matches.length !== 1 || matches[0].product.id !== identities[0].id) return "Ürün kesin olarak belirlenemedi. Tam ürün adını kullanın veya ürün kataloğunu inceleyin.";
      const row = matches[0];
      if (detailed.kind === "stock") return row.cover === null
        ? `${row.product.name}: güvenilir tükenme tahmini için yeterli veri yok.`
        : `${row.product.name}: mevcut stok yaklaşık ${row.cover.toFixed(1)} gün yeter. ${row.demandSource.source === "RECORDED_SALES" ? "Düşük güven: kayıtlı satış ortalaması." : "Stok geçmişine dayalı tahmin."} Yeni teslimatlar ve talep değişimleri sonucu değiştirebilir.`;
      const prices = await getSupplierPrices(storeId, [row.product.id], new Date(+now - 90 * 86400000), now);
      const valid = prices.filter(price => {
        try { const cost = new Decimal(price.netUnitCost); return cost.isFinite() && cost.gt(0); } catch { return false; }
      });
      return valid.length ? `${row.product.name}: son 90 günün kayıtlı KDV hariç birim alış fiyatları: ${valid.map(price => `${price.supplierName}: ${new Decimal(price.netUnitCost).toFixed().replace(".", ",")} TL`).join("; ")}. Güncel teklif değildir.` : "Karşılaştırılabilir kayıtlı alış fiyatı yok.";
    }
    if (!("period" in detailed)) {
      return "Bu soru için geçerli bir analiz dönemi belirlenemedi.";
    }
    const range = assistantPeriod(detailed.period, now);
    if (+range.from >= +range.to) return "Geçerli gerçekleşmiş dönem yok.";
    const identityFilter = { storeId, name: { equals: detailed.name, mode: "insensitive" as const } };
    const identities = detailed.kind === "category"
      ? await prisma.category.findMany({ where: identityFilter, select: { id: true }, take: 2 })
      : await prisma.product.findMany({ where: identityFilter, select: { id: true }, take: 2 });
    if (identities.length !== 1) return "Ürün veya kategori kesin olarak belirlenemedi. Tam adı kullanın.";
    const products = await getProductProfitability(storeId, range.from, range.to, "all",
      detailed.kind === "category" ? { categoryId: identities[0].id } : { productId: identities[0].id });
    const rows = detailed.kind === "category" ? summarizeCategoryProfitability(products) : products;
    const matches = rows.filter(row => row.id === identities[0].id);
    if (matches.length !== 1) return "Bu adla tek bir satış kaydı grubu bulunamadı. Adı ve dönemi kontrol edin.";
    const row = matches[0];
    return `${range.label} · ${row.name}: KDV hariç net satış ${tl(row.revenue)}, brüt kâr ${tl(row.grossProfit)}. Güncel ürün/kategori sınıflaması; belge bazlı muhasebe yuvarlamaları farklı olabilir.`;
  }
  if (!parsed) return "Desteklenen bir soru belirtin.";
  if (parsed.intent === "profit-ranking") {
    const range = assistantPeriod(parsed.period, new Date());
    const products = await getProductMarginReview(storeId, range.from, range.to, "profit");
    if (!products.length) return `${range.label}: bilinen maliyetle pozitif brüt kâr gösteren ürün yok.`;
    return {
      summary: `${range.label}: tarihsel maliyeti bilinen ürünler, brüt kâra göre. Net gelir KDV hariçtir.`,
      products: products.slice(0, parsed.count).map(product => ({
        id: product.id, name: product.name, revenue: tl(product.revenue), profit: tl(product.grossProfit),
      })),
    };
  }
  if (parsed.intent === "purchase") {
    if (scenario !== undefined && (scenario === null || typeof scenario !== "object" || Array.isArray(scenario))) {
      return "Finansal senaryo geçersiz.";
    }
    const input = (scenario ?? {}) as Record<string, unknown>;
    const supply = input.lead !== undefined || input.safety !== undefined
      ? parseSupplyPolicy(
          typeof input.lead === "string" ? input.lead
            : typeof input.lead === "number" && Number.isSafeInteger(input.lead)
              ? String(input.lead) : null,
          typeof input.safety === "string" ? input.safety : null,
        )
      : { leadTimeDays: settings?.leadTimeDays ?? undefined, safetyStock: settings?.safetyStock?.toString() };
    if (supply.leadTimeDays == null || supply.safetyStock == null) {
      return "Sipariş önerisi için mağaza ayarlarında tedarik süresi ve güvenlik stoğu tanımlanmalı. Bu değerler bilinmeden miktar hesaplamıyorum.";
    }
    const stock = await getDashboardStock(storeId);
    const now = new Date();
    const rawBudget = parsed.budget ?? input.budget ?? settings?.orderBudget?.toFixed(2) ?? null;
    const screenBudget = input.budget;
    if (screenBudget !== undefined && screenBudget !== "" && readMoney(screenBudget) === null) {
      return "Ekrandaki bütçe geçersiz. Önce satın alma senaryosunu düzeltin.";
    }
    const budget = readMoney(rawBudget);
    if (rawBudget !== null && rawBudget !== "" && budget === null) {
      return "Bütçe geçersiz. Geçerli bir TL tutarı girilmeden sipariş planı hazırlanamaz.";
    }
    const reserveInput = input.reserve === undefined || input.reserve === ""
      ? settings?.cashReserve?.toFixed(2) ?? "" : input.reserve;
    const paymentInput = input.commitments === undefined ? "" : input.commitments;
    const reserve = readMoney(reserveInput);
    const commitments = readMoney(paymentInput);
    const manual = input.cashGuard !== undefined || paymentInput !== "";
    const automatic = !manual && reserveInput !== "";
    const minimumReserve = settings?.cashReserve;
    const invalid = (reserveInput !== "" && reserve === null)
      || (minimumReserve != null && (reserve === null
        || reserve.lt(minimumReserve.toString())))
      || (paymentInput !== "" && commitments === null)
      || (input.cashGuard !== undefined && input.cashGuard !== "1");
    if (invalid) return "Kasa koruma bilgileri geçersiz; satın alma planı oluşturulmadı.";
    const usingCashGuard = manual || automatic;
    const drawer = usingCashGuard ? await getOpenCashEstimate(storeId) : null;
    const [liquidity, unguardedPayables] = await Promise.all([
      usingCashGuard ? getOperatingLiquidity(storeId, now, drawer?.toString() ?? null, true, false, { receivables: false }) : null,
      usingCashGuard ? null : reviewSupplierObligations(storeId, now, false),
    ]);
    const unguardedOverdue = unguardedPayables?.accounts
      .reduce((sum, account) => sum.plus(account.overdue.toString()), new Decimal(0));
    const paymentNote = unguardedOverdue?.gt(0)
      ? `Doğrulanan gecikmiş tedarikçi ödemeleri ${tl(unguardedOverdue)}; bu tutar plan bütçesinden düşülmedi.`
      : unguardedPayables?.accounts.some(account => !account.consistent) ? "Bazı tedarikçi vadeleri doğrulanamadı." : "";
    const knownDue = liquidity?.payables.accounts
      .reduce((sum, account) => sum.plus(account.overdue.toString()).plus(account.due.toString()), new Decimal(0));
    const guard = resolvePurchaseGuard({
      manual, automatic, invalid,
      incomplete: liquidity?.incomplete ?? false,
      drawer: drawer?.toString() ?? null,
      reserve, commitments,
      knownDue: knownDue ?? null,
      capacity: liquidity?.horizons[2].purchaseCapacity ?? null,
    });
    if (guard.blocked) return "Nakit sınırı doğrulanamadı; satın alma planı oluşturulmadı.";
    const gross = guard.limit;
    const tomorrow = "horizon" in parsed && parsed.horizon === "tomorrow";
    const planningLead = supply.leadTimeDays + (tomorrow ? 1 : 0);
    const { rows, plan } = await planCriticalPurchases(storeId, stock.lowStock, {
      leadTimeDays: planningLead,
      safetyStock: supply.safetyStock,
    }, budget?.toFixed(2) ?? null, now, parsed.count, parsed.adjustment);
    if (!plan) return "İncelenen kritik ürünlerde doğrulanabilir pozitif sipariş önerisi yok. Stok ve Sipariş Planı bölümünden satış geçmişini ve açık siparişleri inceleyin.";
    const names = new Map(rows.map(({ product }) => [
      product.id,
      product.name,
    ]));
    const lowConfidence = new Set(rows.filter(
      row => row.demandSource.source === "RECORDED_SALES"
    ).map(row => row.product.id));
    const balanced = budget === null && gross === null ? null : coordinatePurchasePlans(rows, plan, budget, gross, planningLead)[1];
    const lines = plan.lines.filter(line => balanced ? balanced.ids.includes(line.productId) : line.fits);
    const lowConfidenceCount = lines.filter(
      line => lowConfidence.has(line.productId)
    ).length;
    const priceOf = (line: (typeof lines)[number]) => balanced ? line.budgetCost : line.estimated;
    const groups = new Map<string, { name: string; total: Decimal; lines: { productId: string; quantity: string }[] }>();
    for (const line of lines) {
      if (!line.price) continue;
      const { supplierId, supplierName } = line.price;
      const group = groups.get(supplierId) ?? { name: supplierName, total: new Decimal(0), lines: [] };
      group.total = group.total.plus(priceOf(line)?.toString() ?? "0");
      group.lines.push({ productId: line.productId, quantity: line.quantity });
      groups.set(supplierId, group);
    }
    const unknown = plan.lines.filter(line => !line.price || line.budgetCost === null).length;
    const summary = lines.length ? `Tahmini toplam ${tl(balanced?.net ?? plan.total)} (KDV hariç).` : "Fiyatı doğrulanmış ve plan sınırına uyan kalem bulunamadı.";
    const planQuery = new URLSearchParams();
    for (const key of ["reserve", "commitments", "cashGuard", "lead", "safety"]) {
      const value = input[key];
      if (typeof value === "string" || typeof value === "number") {
        planQuery.set(key, String(value));
      }
    }
    planQuery.set("budget", budget?.toFixed(2) ?? "");
    return {
      summary: `${tomorrow ? "Yarın sipariş varsayımı: stok ihtiyacı bir ek günle hesaplandı. " : ""}${summary} ${lowConfidenceCount ? `${lowConfidenceCount} kalem düşük güvenli kayıtlı satış ortalamasına dayanıyor. ` : ""}${budget && balanced ? `Kalan bütçe ${tl(budget.minus(balanced.net))}. ` : "KDV hariç bütçe girilmedi. "}${parsed.adjustment ? `Temel öneriye göre miktar değişimi: %${parsed.adjustment}. ` : ""}${unknown ? `${unknown} kalemin karşılaştırılabilir alış fiyatı yok. ` : ""}${gross === null ? "Nakit sınırı uygulanmadı." : `Rezerv ve bilinen ödemeler sonrası KDV dahil sınır: ${tl(gross)}.`} ${paymentNote ? paymentNote + " " : ""}${liquidity?.incomplete ? "Bazı ödeme vadeleri doğrulanamadı. " : ""}Sipariş oluşturulmadı.`,
      purchases: lines.map(line => ({
        id: line.productId, name: names.get(line.productId) ?? "Ürün",
        quantity: line.quantity, total: tl(priceOf(line)), supplier: line.price?.supplierName,
      })),
      groups: parsed.group ? Array.from(groups, ([supplierId, group]) => ({
        id: supplierId, name: group.name, count: group.lines.length, total: tl(group.total),
        draftLink: parsed.draft ? assistantDraftHref({ storeId, userId: id }, supplierId, group.lines) : null,
      })) : [],
      link: "/smart-assistant?" + planQuery.toString() + "#inventory",
    };
  }
  if (parsed.intent === "stock") {
    const stock = await getDashboardStock(storeId);
    return stock.lowStockCount
      ? `${stock.lowStockCount} ürün minimum stokta veya altında. İlk ${stock.lowStock.length} ürün: ${stock.lowStock.map(({ product, quantity }) => `${product.name} (${quantity} temel birim)`).join(", ")}. Kaynak: güncel stok kayıtları.`
      : "Minimum seviyesinde veya altında aktif ürün yok. Kaynak: güncel stok kayıtları.";
  }
  if (parsed.intent === "cash") {
    const cash = await getOpenCashEstimate(storeId);
    return cash ? `Açık kasada kayıtlı nakit hareketlerine göre beklenen tutar ${tl(cash)}. Bu bir fiziksel sayım sonucu değildir.` : "Açık kasa oturumu yok.";
  }
  if (parsed.intent === "card-sales" || parsed.intent === "cash-sales" || parsed.intent === "credit-sales") {
    const range = assistantPeriod(parsed.period, new Date());
    const methods = await getSalesByPayment(storeId, range.from, range.to);
    const method = parsed.intent === "cash-sales" ? "CASH" : parsed.intent === "credit-sales" ? "CREDIT" : "CARD";
    const label = method === "CASH" ? "nakit" : method === "CREDIT" ? "veresiye" : "kartlı";
    const mixed = methods.some(row => row.method === "MIXED");
    const caveat = mixed ? " Ödeme ayrımı bulunmayan çoklu ödemelerdeki ilgili ödeme türünün payı bilinmiyor." : "";
    return `${range.label}: ${label} satış tutarı, kayıtlı iadeler düşüldükten sonra ${tl(methods.find(row => row.method === method)?.total ?? (mixed ? null : new Decimal(0)))} (KDV dahil). Bu bir banka hesabı bakiyesi değildir.${caveat}`;
  }
  if (parsed.intent === "supplier" || parsed.intent === "customer") {
    const trade = await getTradeExposure(storeId);
    return parsed.intent === "supplier"
      ? `${trade.suppliers._count} tedarikçinin pozitif borç bakiyesi toplamı ${tl(trade.suppliers._sum.balance ?? (trade.suppliers._count === 0 ? new Decimal(0) : null))}. Bu bir vade raporu değildir.`
      : `${trade.customers._count} müşterinin pozitif borç bakiyesi toplamı ${tl(trade.customers._sum.balance ?? (trade.customers._count === 0 ? new Decimal(0) : null))}. Müşteri bazında ayrıntılar Cari Hesaplar ekranında.`;
  }
  const data = await getAssistantOverview(storeId, parsed.period);
  switch (parsed.intent) {
    case "transaction-count":
      return `${data.range.label}: iptal edilmemiş satış belgesi sayısı ${data.transactions}. İade belgeleri ayrı işlem olarak sayılmadı.`;
    case "margin":
      return data.sales.unknownCostCount || !data.sales.netSales.gt(0)
        ? `${data.range.label}: maliyet eksik veya net satış pozitif değil; marj hesaplanamıyor.`
        : `${data.range.label}: brüt kâr marjı %${new Decimal(data.sales.grossProfit.toString()).div(data.sales.netSales.toString()).mul(100).toFixed(2)}. KDV hariç, gider öncesi.`;
    case "operating-result":
      return data.sales.unknownCostCount ? "Tarihsel maliyet eksik; sonuç hesaplanamıyor."
        : `${data.range.label}: brüt kâr eksi kayıtlı gider ${tl(new Decimal(data.sales.grossProfit.toString()).minus(data.expenses?.toString() ?? "0"))}. Bu net muhasebe kârı değildir; yalnızca kayıtlı giderler düşüldü.`;
    case "profit":
      return data.sales.unknownCostCount
        ? `${data.range.label}: ${data.sales.unknownCostCount} satırın maliyeti eksik olduğu için brüt kâr hesaplanamıyor.`
        : `${data.range.label}: brüt kâr ${tl(data.sales.grossProfit)}. Bu tutar giderler sonrası işletme kârı değildir. Kaynak: muhasebe ve satış kayıtları.`;
    case "expense":
      return `${data.range.label}: kayıtlı gider ${tl(data.expenses)}. Bu tutar nakit çıkışı anlamına gelmez.`;
    case "sales":
      return `${data.range.label}: KDV hariç, iadeler sonrası net satış ${tl(data.sales.netSales)}. Kaynak: muhasebe ve satış kayıtları.`;
    case "recommendations":
      return (await visibleRecommendations(storeId, id, parsed.period ?? "30", overviewRecommendations(data), data.calculatedAt))
        .map(item => item.reason).join(" ") ||
        "İncelenen kayıtlarda gösterilecek güncel öneri yok.";
  }
}
