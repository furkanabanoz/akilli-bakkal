import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { bulkPricePreview } from "@/lib/bulk-pricing";
import { applyBulkPrices } from "./actions";

const fieldClass = "min-h-11 w-full min-w-0 rounded-lg border border-gray-300 bg-background px-3 py-2 text-base font-normal tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600 sm:text-sm";

export default async function BulkPricingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole(["OWNER", "MANAGER"]);
  const query = await searchParams;
  const field = (key: string, fallback = "") => typeof query[key] === "string" ? query[key].slice(0, 120) : fallback;
  const input = {
    category: field("category"), supplier: field("supplier"), mode: field("mode", "change"),
    percent: field("percent").replace(",", "."), rounding: field("rounding", "0.01"),
  };
  const [categories, suppliers] = await Promise.all([
    prisma.category.findMany({ where: { storeId: actor.storeId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.supplier.findMany({ where: { storeId: actor.storeId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  let preview;
  let error = field("error");
  if (input.percent) {
    try { preview = await bulkPricePreview(prisma, actor.storeId, input); }
    catch (failure) { error = failure instanceof Error && failure.message === "BULK_PRICE_TOO_MANY" ? "size" : "input"; }
  }
  const messages: Record<string, string> = {
    size: "En fazla 100 ürün seçilebilir. Filtreyi daraltın.", input: "Filtre ve oran değerlerini kontrol edin.",
    stale: "Önizlemeden sonra ürün bilgileri değişti. Yeniden önizleyin.", confirm: "Onay ve değişiklik nedeni zorunludur.",
    save: "Fiyatlar kaydedilemedi.",
  };
  return <main data-ui-page="products" className="mx-auto max-w-5xl space-y-4 bg-background p-4 text-foreground">
    <header className="border-b border-border pb-4">
      <Link href="/products" className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline">← Ürünlere dön</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Toplu satış fiyatı</h1>
      <p className="mt-1 text-sm text-muted-foreground">Önizleme fiyatları değiştirmez. Sonuçları kontrol edip ayrı adımda onaylayın.</p>
      <p className="mt-1 text-sm text-muted-foreground">Hedef kâr marjı KDV hariç satış ve kayıtlı ortalama stok maliyeti üzerinden hesaplanır; ortalama maliyet yoksa mevcut alış fiyatı kullanılır. Fiyatlar seçilen adıma yukarı yuvarlanır.</p>
    </header>
    {Object.hasOwn(messages, error) && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{messages[error]}</p>}
    {query.saved === "1" && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Fiyat değişiklikleri kaydedildi.</p>}
    <form aria-labelledby="price-rule-title" className="grid items-end gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2 sm:p-5">
      <h2 id="price-rule-title" className="font-semibold sm:col-span-2">Ürün kapsamı ve fiyat kuralı</h2>
      <p id="price-scope" className="text-sm text-muted-foreground sm:col-span-2">
        Kategori veya tedarikçi seçin. İkisini de seçerseniz yalnızca her iki koşula uyan ürünler listelenir. En fazla 100 ürünü önizleyebilirsiniz.
      </p>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Kategori <select className={fieldClass} name="category" aria-describedby="price-scope" defaultValue={input.category}><option value="">Seçilmedi</option>{categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Geçmiş alış tedarikçisi <select className={fieldClass} name="supplier" aria-describedby="price-scope" defaultValue={input.supplier}><option value="">Seçilmedi</option>{suppliers.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">İşlem <select className={fieldClass} name="mode" defaultValue={input.mode}><option value="change">Yüzdelik değişim</option><option value="margin">Hedef brüt marj</option></select></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Yüzde <input className={fieldClass} name="percent" placeholder="Örn. 12,5" aria-describedby="rate-hint" inputMode="decimal" defaultValue={input.percent} required /></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Yukarı yuvarlama (TL) <select className={fieldClass} name="rounding" defaultValue={input.rounding}>{["0.01", "0.05", "0.10", "0.50", "1.00"].map(value => <option key={value} value={value}>{value.replace(".", ",")}</option>)}</select></label>
      <button className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Önizle</button>
      <p id="rate-hint" className="text-xs leading-5 text-muted-foreground sm:col-span-2">
        Fiyatı düşürmek için negatif oran girin (ör. -10). Hedef brüt marj 0 veya daha yüksek ve 100’den küçük olmalıdır.
      </p>
    </form>
    {preview && <section aria-labelledby="price-preview-title" className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h2 id="price-preview-title" className="border-b border-border pb-3 font-semibold">Fiyat önizlemesi · {preview.rows.length} ürün</h2>
      {preview.rows.length === 0 ? (
        <p role="status" className="rounded-xl border border-dashed p-4 text-sm">Bu filtrelere uyan ürün bulunamadı.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card text-sm shadow-sm">
          {preview.rows.map(row => (
            <li className="grid items-center gap-1 p-3 sm:grid-cols-2" key={row.id}>
              <span className="font-medium [overflow-wrap:anywhere]">{row.name}</span>
              <span className="tabular-nums sm:text-right">
                <span className="sr-only">Mevcut fiyat: </span>{row.previous} TL
                <span aria-hidden="true"> → </span>
                {row.next ? <strong><span className="sr-only">Yeni fiyat: </span>{row.next} TL</strong> : "Atlanacak (maliyet bilinmiyor veya fiyat geçersiz)"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {preview.rows.some(row => row.next && row.next !== row.previous) && <form action={applyBulkPrices.bind(null, input, preview.fingerprint)} className="grid gap-3 rounded-xl border bg-card p-4">
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Değişiklik nedeni <input className={fieldClass} name="reason" maxLength={300} required /></label>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input className="size-5 shrink-0 accent-emerald-700" type="checkbox" name="confirm" required /> Önizlemedeki fiyatları onaylıyorum</label>
        <button className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Değişiklikleri kaydet</button>
      </form>}
    </section>}
  </main>;
}
