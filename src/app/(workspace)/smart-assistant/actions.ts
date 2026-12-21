"use server";

import { requireRole } from "@/lib/auth-guard";
import { getAssistantOverview, overviewRecommendations } from "@/lib/smart-assistant/engine";
import { assistantPeriod, assistantPeriodFilter, parseQuestion } from "@/lib/smart-assistant/conversation";
import { getOpenCashEstimate, getTradeExposure } from "@/lib/smart-assistant/finance";
import { getDashboardStock } from "@/lib/dashboard-stock";
import { consumeRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { getAssistantSettings, parseSupplyPolicy, recommendationKey, visibleRecommendations } from "@/lib/smart-assistant/preferences";
import { getSalesByPayment } from "@/lib/smart-assistant/sales";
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

export async function askAssistant(question: string) {
  const { storeId, id } = await requireRole(["OWNER", "MANAGER"]);
  const parsed = typeof question === "string" ? parseQuestion(question) : null;
  if (!parsed) return "Bu soruyu güvenilir biçimde yanıtlayamıyorum. Hazır sorulardan birini deneyin. Kâr ve ciro ayrı hesaplanır.";

  if ((await getAssistantSettings(storeId))?.enabled === false) return "Akıllı Asistan bu mağazada kapalı.";
  const limit = await consumeRateLimit("smart-assistant-question", `${storeId}:${id}`, 15, 60_000);
  if (!limit.allowed) return `Çok sık soru gönderdiniz. ${limit.retryAfterSeconds} saniye sonra yeniden deneyin.`;
  const tl = (amount: { toFixed: (digits: number) => string } | null) =>
    (amount?.toFixed(2) ?? "0.00").replace(".", ",") + " TL";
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
