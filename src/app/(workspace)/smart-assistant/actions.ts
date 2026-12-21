"use server";

import { requireRole } from "@/lib/auth-guard";
import { getAssistantOverview, overviewRecommendations } from "@/lib/smart-assistant/engine";
import { assistantPeriod, assistantPeriodFilter, resolveAssistantQuestion } from "@/lib/smart-assistant/conversation";
import { getOpenCashEstimate, getTradeExposure } from "@/lib/smart-assistant/finance";
import { getDashboardStock } from "@/lib/dashboard-stock";
import { consumeRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { getAssistantSettings, parseSupplyPolicy, recommendationKey, visibleRecommendations } from "@/lib/smart-assistant/preferences";
import { getSalesByPayment } from "@/lib/smart-assistant/sales";
import { planCriticalPurchases } from "@/lib/smart-assistant/purchasing";
import { getProductMarginReview } from "@/lib/smart-assistant/profitability";
import { redirect } from "next/navigation";

export async function saveAssistantSettings(form: FormData) {
  const { storeId } = await requireRole(["OWNER"]);
  const lead = form.get("lead");
  const safety = form.get("safety");
  const { leadTimeDays, safetyStock } = parseSupplyPolicy(lead, safety);
  if ((lead !== "" || safety !== "") && (leadTimeDays === undefined || safetyStock === undefined)) {
    redirect("/smart-assistant?settings=invalid");
  }
  const data = { enabled: form.get("enabled") === "on", leadTimeDays: leadTimeDays ?? null, safetyStock: safetyStock ?? null };
  await prisma.smartAssistantSettings.upsert({ where: { storeId }, update: data, create: { storeId, ...data } });
  redirect("/smart-assistant?settings=saved");
}

export async function updateRecommendationState(form: FormData) {
  const { storeId, id: userId } = await requireRole(["OWNER", "MANAGER"]);
  const period = assistantPeriodFilter(form.get("period"));
  const status = form.get("status");
  const recommendationId = form.get("recommendation");
  const now = new Date();
  const back = "/smart-assistant?period=" + period;
  if (status !== "READ" && status !== "SNOOZED" && status !== "DISMISSED") redirect(back);
  if ((await getAssistantSettings(storeId))?.enabled === false) redirect(back);
  const overview = await getAssistantOverview(storeId, period, now);
  const item = overviewRecommendations(overview).find(candidate => candidate.id === recommendationId);
  if (!item || String(item.evidence) !== form.get("evidence")) redirect(back);
  const fingerprint = recommendationKey(item.id, period);
  const expiresAt = status === "READ" ? null : new Date(+now + (status === "SNOOZED" ? 1 : 30) * 86_400_000);
  const data = { status, evidence: item.evidence, expiresAt };
  await prisma.smartRecommendationState.upsert({
    where: { storeId_userId_fingerprint: { storeId, userId, fingerprint } },
    update: data,
    create: { storeId, userId, fingerprint, ...data },
  });
  redirect(back);
}

export async function askAssistant(question: string, context?: unknown) {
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
    (amount?.toFixed(2) ?? "0.00").replace(".", ",") + " TL";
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
    if (settings?.leadTimeDays == null || settings.safetyStock == null) {
      return "Sipariş önerisi için mağaza ayarlarında tedarik süresi ve güvenlik stoğu tanımlanmalı. Bu değerler bilinmeden miktar hesaplamıyorum.";
    }
    const stock = await getDashboardStock(storeId);
    const { rows, plan } = await planCriticalPurchases(storeId, stock.lowStock, {
      leadTimeDays: settings.leadTimeDays,
      safetyStock: settings.safetyStock.toString(),
    }, parsed.budget, new Date(), parsed.count);
    if (!plan) return "İncelenen kritik ürünlerde doğrulanabilir pozitif sipariş önerisi yok. Stok ve Sipariş Planı bölümünden satış geçmişini ve açık siparişleri inceleyin.";
    const names = new Map(rows.map(({ product }) => [product.id, product.name]));
    const lines = plan.lines.filter(line => line.fits);
    const unknown = plan.lines.filter(line => !line.price).length;
    const summary = lines.length ? `Tahmini toplam ${tl(plan.total)} (KDV hariç).` : "Fiyatı doğrulanmış ve plan sınırına uyan kalem bulunamadı.";
    return {
      summary: `${summary} ${unknown ? `${unknown} kalemin karşılaştırılabilir alış fiyatı yok. ` : ""}En fazla ${parsed.count} kritik ürün ve son 90 günlük alış kayıtları incelendi; sipariş oluşturulmadı.`,
      purchases: lines.map(line => ({
        id: line.productId, name: names.get(line.productId) ?? "Ürün",
        quantity: line.quantity, total: tl(line.estimated), supplier: line.price?.supplierName,
      })),
      groups: parsed.group ? plan.groups.map(group => ({ id: group.id, name: group.name, count: group.count, total: tl(group.total) })) : [],
      link: "/smart-assistant#inventory",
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
    return `${range.label}: kartlı satış tutarı, kayıtlı iadeler düşüldükten sonra ${tl(methods.find(row => row.method === "CARD")?.total ?? null)} (KDV dahil). Bu bir banka hesabı bakiyesi değildir.${caveat}`;
  }
  if (parsed.intent === "supplier" || parsed.intent === "customer") {
    const trade = await getTradeExposure(storeId);
    return parsed.intent === "supplier"
      ? `${trade.suppliers._count} tedarikçinin pozitif borç bakiyesi toplamı ${tl(trade.suppliers._sum.balance)}. Bu bir vade raporu değildir.`
      : `${trade.customers._count} müşterinin pozitif borç bakiyesi toplamı ${tl(trade.customers._sum.balance)}. Müşteri bazında ayrıntılar Cari Hesaplar ekranında.`;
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
