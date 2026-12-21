import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { paymentMethodLabel } from "@/lib/payment-labels";
import { getInventoryInsights } from "@/lib/inventory-insights-query";
import { prisma } from "@/lib/prisma";
import { getAssistantOverview, overviewRecommendations } from "@/lib/smart-assistant/engine";
import { assistantPeriodFilter, assistantPeriods, exampleQuestions } from "@/lib/smart-assistant/conversation";
import { getCashFlowForecast, getExpenseAnomaly, getOpenCashEstimate, getTradeExposure } from "@/lib/smart-assistant/finance";
import { getProductMarginReview } from "@/lib/smart-assistant/profitability";
import { compareCompletedSales, getSalesByPayment } from "@/lib/smart-assistant/sales";
import { estimatePurchasePlan } from "@/lib/smart-assistant/purchasing";
import { getAssistantSettings, parseSupplyPolicy, visibleRecommendations } from "@/lib/smart-assistant/preferences";
import { saveAssistantSettings, updateRecommendationState } from "./actions";
import QuestionPanel from "./question-panel";

export default async function SmartAssistantPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { storeId, id, role } = await requireRole(["OWNER", "MANAGER"]);
  const { period, lead, safety, budget, forecast, margin, sales, expense, settings: settingsResult } = await searchParams;
  const settings = await getAssistantSettings(storeId);
  const settingsPanel = role === "OWNER" && <details open={settings?.enabled === false || settingsResult === "invalid"} className="space-y-2 rounded-xl border bg-card p-4">
    <summary className="cursor-pointer font-semibold">Mağaza ayarları</summary>
    <form action={saveAssistantSettings} className="flex flex-wrap items-end gap-3 text-sm">
      <label className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={settings?.enabled ?? true} /> Asistan etkin</label>
      <label>Varsayılan tedarik (gün)<input className="block rounded border bg-background p-2" name="lead" type="number" min={0} max={365} defaultValue={settings?.leadTimeDays ?? undefined} /></label>
      <label>Varsayılan güvenlik stoğu<input className="block rounded border bg-background p-2" name="safety" inputMode="decimal" maxLength={12} defaultValue={settings?.safetyStock?.toString()} /></label>
      <button className="rounded border px-3 py-2">Ayarları kaydet</button>
    </form>
    <p className="text-sm text-muted-foreground">Sipariş varsayımlarını kaldırmak için iki alanı da boş bırakın.</p>
    {settingsResult === "invalid" && <p role="status" className="text-sm">İki sipariş varsayımını birlikte ve geçerli değerlerle girin.</p>}
    {settingsResult === "saved" && <p role="status" className="text-sm">Mağaza ayarları kaydedildi.</p>}
  </details>;
  if (settings?.enabled === false) return <main className="mx-auto max-w-6xl space-y-4 p-4">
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
  const [data, trade, cash, projection] = await Promise.all([
    getAssistantOverview(storeId, selected, now),
    getTradeExposure(storeId),
    getOpenCashEstimate(storeId),
    forecast === "cash" ? getCashFlowForecast(storeId, now) : null,
  ]);
  const inventory = data.stock.lowStock.length ? await getInventoryInsights(prisma, storeId, {
    page: 1, productIds: data.stock.lowStock.map(({ product }) => product.id), leadTimeDays, safetyStock,
  }, data.calculatedAt) : null;
  const budgetInput = typeof budget === "string" ? budget.replace(",", ".") : "";
  const validatedBudget = /^\d{1,10}(\.\d{1,2})?$/.test(budgetInput) ? budgetInput : null;
  const rowsByProduct = new Map(inventory?.rows.map(row => [row.product.id, row]));
  const candidates = data.stock.lowStock.flatMap(({ product }) => {
    const quantity = rowsByProduct.get(product.id)?.insight?.recommendedQuantity;
    return quantity && quantity !== "0" ? [{ productId: product.id, quantity }] : [];
  });
  const plan = candidates.length ? await estimatePurchasePlan(storeId, candidates, validatedBudget, now) : null;
  const marginReview = margin === "review" ? await getProductMarginReview(storeId, data.range.from, data.range.to) : null;
  const [paymentRows, salesComparison, expenseIncrease] = await Promise.all([
    sales === "review" ? getSalesByPayment(storeId, data.range.from, data.range.to) : null,
    sales === "review" && (selected === "7" || selected === "30") ? compareCompletedSales(selected, storeId, now) : null,
    expense === "review" ? getExpenseAnomaly(storeId, now) : null,
  ]);
  const recommendations = await visibleRecommendations(storeId, id, selected, overviewRecommendations(data), now);
  const money = (amount: { toFixed: (digits: number) => string } | null) =>
    (amount?.toFixed(2) ?? "0.00").replace(".", ",") + " TL";
  return <main className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold">Akıllı Asistan</h1>
        <p className="mt-1 text-sm text-muted-foreground">{data.range.label} · Son analiz: <time dateTime={data.calculatedAt.toISOString()}>{data.calculatedAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}</time></p>
      </div>
      <form className="flex flex-wrap items-center gap-2">
        <label htmlFor="assistant-period" className="text-sm">Dönem</label>
        <select id="assistant-period" name="period" defaultValue={selected} className="rounded-lg border bg-background p-2 text-sm">
          {Object.entries(assistantPeriods).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        {leadTimeDays !== undefined && <input type="hidden" name="lead" value={leadTimeDays} />}
        {safetyStock !== undefined && <input type="hidden" name="safety" value={safetyStock} />}
        {validatedBudget !== null && <input type="hidden" name="budget" value={validatedBudget} />}
        <button className="rounded-lg border px-3 py-2 text-sm hover:bg-muted">Yenile</button>
      </form>
    </header>
    <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {[
        ["Net satış · KDV hariç", money(data.sales.netSales)],
        ["Brüt kâr · giderler hariç", data.sales.unknownCostCount ? "Maliyet eksik" : money(data.sales.grossProfit)],
        ["Kayıtlı gider", money(data.expenses)],
        ["Kritik stok · güncel", String(data.stock.lowStockCount)],
      ].map(([label, value]) => <div key={label} className="rounded-xl border bg-card p-3">
        <dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold tabular-nums">{value}</dd>
      </div>)}
    </dl>
    <section className="space-y-2 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">Satış hareketleri</h2>
      <p className="text-sm">{data.transactions} satış işlemi (iptal edilenler hariç).</p>
      {paymentRows === null ? <Link className="text-sm underline" prefetch={false} href={{ query: { period: selected, sales: "review" } }}>Ödeme dağılımını ve dönem kıyasını incele</Link> : <>
        <p className="text-sm text-muted-foreground">Ödeme tutarları KDV dahil, iadeler düşülmüştür. Ayrıştırılamayan eski çoklu ödemeler ayrı gösterilir.</p>
        <dl className="flex flex-wrap gap-3 text-sm">
          {paymentRows.map(row => <div key={row.method}><dt>{paymentMethodLabel(row.method)}</dt><dd className="font-semibold">{money(row.total)}</dd></div>)}
        </dl>
        {!paymentRows.length && <p className="text-sm">Bu dönemde ödeme hareketi yok.</p>}
        {salesComparison
          ? <p className="text-sm">Önceki eşit uzunluktaki tamamlanmış döneme göre net satış: {money(salesComparison.previous)} → {money(salesComparison.current)}{salesComparison.change === null ? " (yüzdelik değişim hesaplanamadı)" : ` (%${salesComparison.change.toFixed(1)})`}.</p>
          : <p className="text-sm">Eşit uzunlukta dönem kıyası için son 7 veya son 30 tamamlanmış günü seçin.</p>}
      </>}
    </section>
    <section className="space-y-2 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">Güncel cari ve kasa</h2>
      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><dt>Pozitif müşteri borcu</dt><dd className="font-medium">{money(trade.customers._sum.balance)}</dd></div>
        <div><dt>Pozitif tedarikçi borcu</dt><dd className="font-medium">{money(trade.suppliers._sum.balance)}</dd></div>
        <div><dt>Veresiye limiti</dt><dd>{trade.limits.approaching} eşikte (%90+) · {trade.limits.exceeded} aşım</dd></div>
        <div><dt>Açık kasada beklenen nakit</dt><dd>{cash === null ? "Açık kasa yok" : money(cash)}</dd></div>
      </dl>
      <p className="text-sm text-muted-foreground">Pozitif ticari bakiyeler vadesi geçmiş borç anlamına gelmez. Beklenen kasa nakdi fiziksel sayım değildir ve kartı içermez.</p>
      {expense !== "review" ? <Link className="block text-sm underline" prefetch={false} href={{ query: { period: selected, expense: "review" } }}>Dünkü gider sapmasını incele</Link>
        : expenseIncrease ? <p className="rounded-lg bg-muted p-3 text-sm">Dünkü gider {money(expenseIncrease.actual)}; önceki {expenseIncrease.days} gider kayıtlı günün ortancası {money(expenseIncrease.baseline)}. Ortanca mutlak sapma: {money(expenseIncrease.deviation)}. Bu istatistiksel uyarı tek başına hata kanıtı değildir.</p>
        : <p className="text-sm text-muted-foreground">Gider artışı sinyali yok veya güvenilir karşılaştırma için yeterli kayıt yok.</p>}
      {forecast !== "cash" ? <Link className="text-sm underline" href={{ query: {
        period: selected, forecast: "cash",
        ...(leadTimeDays !== undefined ? { lead: leadTimeDays } : {}),
        ...(safetyStock !== undefined ? { safety: safetyStock } : {}),
      } }}>Bugünün net nakit hareketini tahmin et</Link> : projection ? <div className="rounded-lg bg-muted p-3 text-sm">
        <p>Bugünün tam günü için net kasa hareketi tahmini: <strong>{projection.value.replace(".", ",")} TL</strong> · Tarihsel hata aralığı: {projection.low.replace(".", ",")} – {projection.high.replace(".", ",")} TL</p>
        <p>Geçmiş: {projection.days} tamamlanmış gün, {new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul" }).format(projection.from)} tarihinden bugüne kadar (bugün hariç). Yöntem: {projection.method === "previous-weekday" ? "önceki haftanın aynı günü" : "son 7 gün ortalaması"}.</p>
        <p>Güven sınırlı: son 7 geçmiş gündeki ortalama mutlak hata {projection.error.replace(".", ",")} TL. Aralık olasılık garantisi değildir; açılış bakiyesi ve kart işlemleri dahil değildir.</p>
      </div> : <p className="text-sm text-muted-foreground">Nakit tahmini için yeterli tamamlanmış gün veya kayıtlı hareket yok.</p>}
    </section>
    <section className="space-y-2 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">Ürün kârlılığı</h2>
      {marginReview === null ? <Link className="text-sm underline" href={{ query: { period: selected, margin: "review" } }}>Düşük marjlı ürünleri incele</Link> : <>
        <p className="text-sm text-muted-foreground">Pozitif net gelirde %10 altı marj veya eksik maliyet; ilk 15 sonuç. Satış ve iade satırları kendi kayıt tarihlerinde, KDV hariç ve geçmiş maliyetlerle hesaplanır. Fiş yuvarlamaları nedeniyle muhasebe toplamından farklı olabilir.</p>
        {!marginReview.length && <p className="text-sm">Bu dönemde ölçütlere uyan ürün yok.</p>}
        {marginReview.map(row => <div key={row.id} className="flex flex-wrap justify-between gap-2 border-t py-2 text-sm">
          <Link className="underline" href={`/products/${row.id}`}>{row.name}</Link>
          <span>{row.grossProfit ? `Brüt kâr: ${money(row.grossProfit)} · Marj: %${row.grossProfit.div(row.revenue).mul(100).toFixed(1)}` : "Maliyet bilinmiyor"}</span>
        </div>)}
      </>}
    </section>
    <section className="space-y-2 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">İncelenecek konular</h2>
      {!recommendations.length && <p className="text-sm text-muted-foreground">Gösterilecek açık uyarı yok.</p>}
      {recommendations.map(item => <article key={item.id} className="border-t py-2 text-sm">
        <Link className="font-medium underline underline-offset-2" href={item.destination}>{item.label}</Link>
        {item.read && <span className="ml-2 text-muted-foreground">Okundu</span>}
        <p className="mt-1 text-muted-foreground">{item.reason}</p>
        <form action={updateRecommendationState} className="mt-1 flex flex-wrap gap-2">
          <input type="hidden" name="period" value={selected} />
          <input type="hidden" name="recommendation" value={item.id} />
          <input type="hidden" name="evidence" value={item.evidence} />
          {!item.read && <button className="rounded border px-2 py-1" name="status" value="READ">Okundu işaretle</button>}
          <button className="rounded border px-2 py-1" name="status" value="SNOOZED">1 gün ertele</button>
          <button className="rounded border px-2 py-1" name="status" value="DISMISSED">30 gün gizle</button>
        </form>
      </article>)}
    </section>
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">Kritik stok ve sipariş planı</h2>
      <p className="text-sm text-muted-foreground">En düşük stoklu en fazla 8 kritik ürün. Hız kayıtlı satışlardan hesaplanır; stoksuz günler ayrıştırılmadığı için gerçek talep daha yüksek olabilir.</p>
      <form className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="period" value={selected} />
        <label>Tedarik süresi (gün)<input className="block rounded border bg-background p-2" name="lead" type="number" min={0} max={365} defaultValue={leadTimeDays} required /></label>
        <label>Güvenlik stoğu (temel birim)<input className="block rounded border bg-background p-2" name="safety" inputMode="decimal" maxLength={12} defaultValue={safetyStock} required /></label>
        <label>KDV hariç bütçe (TL, isteğe bağlı)<input className="block rounded border bg-background p-2" name="budget" inputMode="decimal" maxLength={13} defaultValue={validatedBudget ?? undefined} /></label>
        <button className="rounded border px-3 py-2">Hesapla</button>
      </form>
      {(lead !== undefined || safety !== undefined) && (leadTimeDays === undefined || safetyStock === undefined) &&
        <p role="status" className="text-sm">0–365 gün arasında süre ve sıfır veya pozitif bir güvenlik stoğu girin.</p>}
      {budgetInput !== "" && validatedBudget === null && <p role="status" className="text-sm">Bütçe geçersiz; bütçe sınırı uygulanmadı.</p>}
      {plan && <p className="text-sm">Fiyatı bilinen {plan.lines.filter(line => line.fits).length} uygun kalemin tahmini toplamı: <strong>{money(plan.total)}</strong> (KDV hariç). Son 90 günün karşılaştırılabilir faturaları kullanıldı; fiyat teklifi değildir.</p>}
      {!inventory?.rows.length && <p className="text-sm text-muted-foreground">Listelenecek kritik ürün yok.</p>}
      {inventory?.rows.map(({ product, insight, pendingQuantity }) => {
        const quantity = insight?.recommendedQuantity;
        const cost = plan?.lines.find(line => line.productId === product.id);
        const draftLink = quantity && quantity !== "0"
          ? `/purchases/orders?${new URLSearchParams({ product: product.id, quantity })}`
          : null;
        return <article className="space-y-1 border-t py-2 text-sm" key={product.id}>
          <Link className="font-medium underline" href={`/products/${product.id}`}>{product.name}</Link>
          <p>Stok: {product.inventory?.quantity.toString() ?? "Kayıt yok"} · Açık sipariş: {pendingQuantity} · Günlük kayıtlı hız: {insight?.daily30 ?? "Hesaplanamadı"}</p>
          {insight?.coverDays != null && <p>Yaklaşık {insight.coverDays} gün yeterli (30 günlük kayıtlı hızla).</p>}
          {quantity != null && <p>Öneri: {quantity} temel birim {draftLink && <Link className="underline" href={draftLink}>Taslağı incele</Link>}</p>}
          {cost && <p>{cost.price
            ? <><Link className="underline" href={`/suppliers/${cost.price.supplierId}`}>{cost.price.supplierName}</Link> · {money(cost.estimated)} tahmini{!cost.fits && " · bütçe dışında"}{cost.price.costChanged && " · önceki karşılaştırılabilir kayda göre birim maliyet yükseldi"}</>
            : "Karşılaştırılabilir güncel alış maliyeti yok; tahmini toplama katılmadı."}</p>}
        </article>;
      })}
    </section>
    <nav aria-label="İşletme analizleri" className="flex flex-wrap gap-2">
      {([["Stok ve sipariş önerileri", "/products/analysis"], ["Açık siparişler", "/purchases/orders"], ["Satış analizi", "/insights"], ["Cari hesaplar", "/customers"], ["Kasa ve giderler", "/cash"]] as const)
        .map(([label, href]) => <Link className="rounded-lg border px-3 py-2 text-sm hover:bg-muted" key={href} href={href}>{label}</Link>)}
    </nav>
    <QuestionPanel examples={exampleQuestions} />
    {settingsPanel}
  </main>;
}
