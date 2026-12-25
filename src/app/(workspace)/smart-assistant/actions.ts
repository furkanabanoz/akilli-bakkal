"use server";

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
import { getProductMarginReview } from "@/lib/smart-assistant/profitability";
import { redirect } from "next/navigation";
import { readMoney } from "@/lib/smart-assistant/decision";
import Decimal from "decimal.js";
import { assistantDraftHref } from "@/lib/smart-assistant/draft-proof";

export async function saveAssistantSettings(form: FormData) {
  const { storeId } = await requireRole(["OWNER"]);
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
  redirect("/smart-assistant?settings=saved");
}

export async function updateRecommendationState(form: FormData) {
  const { storeId, id: userId } = await requireRole(["OWNER", "MANAGER"]);
  const period = assistantPeriodFilter(form.get("period"));
  const status = form.get("status");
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
  const back = "/smart-assistant?" + query.toString() + "#recommendations";
  if (status !== "READ" && status !== "SNOOZED" && status !== "DISMISSED" && status !== "ACCEPTED") redirect(back);
  if ((await getAssistantSettings(storeId))?.enabled === false) redirect(back);
  const overview = await getAssistantOverview(storeId, period, now);
  const item = overviewRecommendations(overview).find(candidate => candidate.id === recommendationId);
  if (!item || String(item.evidence) !== form.get("evidence")) redirect(back);
  const fingerprint = recommendationKey(item.id, period);
  const expiresAt = status === "SNOOZED" ? new Date(+now + 86_400_000) : null;
  const data = { status, evidence: item.evidence, expiresAt };
  await prisma.smartRecommendationState.upsert({
    where: { storeId_userId_fingerprint: { storeId, userId, fingerprint } },
    update: data,
    create: { storeId, userId, fingerprint, ...data },
  });
  redirect(back);
}

export async function askAssistant(question: string, context?: unknown, scenario?: unknown) {
  const { storeId, id } = await requireRole(["OWNER", "MANAGER"]);
  const parsed = typeof question === "string" ? resolveAssistantQuestion(question, context) : null;
  if (!parsed) return "Bu soruyu güvenilir biçimde yanıtlayamıyorum. Hazır sorulardan birini deneyin. Kâr ve ciro ayrı hesaplanır.";
  if ("period" in parsed && parsed.period?.includes("..")) {
    const range = assistantPeriod(parsed.period, new Date());
    if (+range.from >= +range.to) return "Bu aralık için henüz gerçekleşmiş gün yok.";
  }

  const settings = await getAssistantSettings(storeId);
  if (settings?.enabled === false) return "Akıllı Asistan bu mağazada kapalı.";
  const limit = await consumeRateLimit("smart-assistant-question", `${storeId}:${id}`, 15, 60_000);
  if (!limit.allowed) return `Çok sık soru gönderdiniz. ${limit.retryAfterSeconds} saniye sonra yeniden deneyin.`;
  const tl = (amount: { toFixed: (digits: number) => string } | null) =>
    amount === null ? "Bilinmiyor" : amount.toFixed(2).replace(".", ",") + " TL";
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
    const drawer = manual || automatic ? await getOpenCashEstimate(storeId) : null;
    const liquidity = manual || automatic
      ? await getOperatingLiquidity(storeId, now, drawer?.toString() ?? null, true) : null;
    const knownDue = liquidity?.payables.accounts.filter(account => account.consistent)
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
    const { rows, plan } = await planCriticalPurchases(storeId, stock.lowStock, {
      leadTimeDays: supply.leadTimeDays,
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
    const balanced = budget === null && gross === null ? null : coordinatePurchasePlans(rows, plan, budget, gross, supply.leadTimeDays)[1];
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
      summary: `${summary} ${lowConfidenceCount ? `${lowConfidenceCount} kalem düşük güvenli kayıtlı satış ortalamasına dayanıyor. ` : ""}${budget && balanced ? `Kalan bütçe ${tl(budget.minus(balanced.net))}. ` : "KDV hariç bütçe girilmedi. "}${parsed.adjustment ? `Temel öneriye göre miktar değişimi: %${parsed.adjustment}. ` : ""}${unknown ? `${unknown} kalemin karşılaştırılabilir alış fiyatı yok. ` : ""}${gross === null ? "Nakit sınırı uygulanmadı." : `Rezerv ve bilinen ödemeler sonrası KDV dahil sınır: ${tl(gross)}.`} ${liquidity?.incomplete ? "Bazı ödeme vadeleri doğrulanamadı. " : ""}Sipariş oluşturulmadı.`,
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
  if (parsed.intent === "card-sales") {
    const range = assistantPeriod(parsed.period, new Date());
    const methods = await getSalesByPayment(storeId, range.from, range.to);
    const mixed = methods.some(row => row.method === "MIXED");
    const caveat = mixed ? " Ödeme ayrımı bulunmayan çoklu ödemelerdeki kart payı bilinmiyor." : "";
    return `${range.label}: kartlı satış tutarı, kayıtlı iadeler düşüldükten sonra ${tl(methods.find(row => row.method === "CARD")?.total ?? (mixed ? null : new Decimal(0)))} (KDV dahil). Bu bir banka hesabı bakiyesi değildir.${caveat}`;
  }
  if (parsed.intent === "supplier" || parsed.intent === "customer") {
    const trade = await getTradeExposure(storeId);
    return parsed.intent === "supplier"
      ? `${trade.suppliers._count} tedarikçinin pozitif borç bakiyesi toplamı ${tl(trade.suppliers._sum.balance ?? (trade.suppliers._count === 0 ? new Decimal(0) : null))}. Bu bir vade raporu değildir.`
      : `${trade.customers._count} müşterinin pozitif borç bakiyesi toplamı ${tl(trade.customers._sum.balance ?? (trade.customers._count === 0 ? new Decimal(0) : null))}. Müşteri bazında ayrıntılar Cari Hesaplar ekranında.`;
  }
  const data = await getAssistantOverview(storeId, parsed.period);
  switch (parsed.intent) {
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
        "İncelenen kayıtlarda stok eşiği, teslimat, kasa farkı veya eksik maliyet uyarısı yok.";
  }
}
