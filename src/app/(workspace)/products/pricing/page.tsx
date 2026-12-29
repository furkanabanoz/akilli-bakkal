import Link from "next/link";
import Decimal from "decimal.js";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { BULK_PRICE_LIMIT, bulkPricePreview } from "@/lib/bulk-pricing";
import { applyBulkPrices } from "./actions";

const fieldClass = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-base font-normal tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600 sm:text-sm";
const PAGE_SIZE = 100;

export default async function BulkPricingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole(["OWNER", "MANAGER"]);
  const query = await searchParams;
  const field = (key: string, fallback = "") => typeof query[key] === "string" ? query[key].slice(0, 120) : fallback;
  const input = {
    all: field("all"), ids: typeof query.ids === "string" ? [query.ids] : query.ids ?? [],
    category: field("category"), supplier: field("supplier"), mode: field("mode", "change"),
    percent: field("percent").replace(",", "."), rounding: field("rounding", "0.01"),
    minPrice: field("minPrice").replace(",", "."), maxPrice: field("maxPrice").replace(",", "."),
  };
  const [categories, suppliers, activeCount] = await Promise.all([
    prisma.category.findMany({ where: { storeId: actor.storeId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.supplier.findMany({ where: { storeId: actor.storeId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.product.count({ where: { storeId: actor.storeId, active: true } }),
  ]);
  let preview;
  let error = field("error");
  if (input.percent) {
    try {
      preview = await bulkPricePreview(prisma, actor.storeId, input);
      // A multi-page preview is one reviewed snapshot. If it changes while
      // navigating, do not allow approval of the replacement snapshot.
      if (field("preview") && field("preview") !== preview.fingerprint) {
        preview = undefined;
        error = "stale";
      }
    }
    catch (failure) { error = failure instanceof Error && failure.message === "BULK_PRICE_TOO_MANY" ? "size" : "input"; }
  }
  const messages: Record<string, string> = {
    size: `En fazla ${BULK_PRICE_LIMIT.toLocaleString("tr-TR")} ürün seçilebilir. Filtreyi daraltın.`,
    input: "Filtre ve oran değerlerini kontrol edin. Bütün ürünler için kapsamı onaylayın.",
    stale: "Önizlemeden sonra ürün bilgileri değişti. Yeniden önizleyin.",
    confirm: "Onay ve değişiklik nedeni zorunludur.",
    save: "Fiyatlar kaydedilemedi.",
  };
  const pageCount = Math.max(1, Math.ceil((preview?.rows.length ?? 0) / PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, Number.parseInt(field("page", "1"), 10) || 1));
  const rows = preview?.rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) ?? [];
  const changed = preview?.rows.filter(row => row.next && row.next !== row.previous) ?? [];
  const skipped = preview?.rows.filter(row => !row.next).length ?? 0;
  const increased = changed.filter(row => new Decimal(row.next!).gt(row.previous)).length;
  function previewPageHref(nextPage: number) {
    const { ids, ...fields } = input;
    const params = new URLSearchParams(Object.entries(fields).filter(([, value]) => value !== ""));
    ids.forEach(id => params.append("ids", id));
    params.set("page", String(nextPage));
    params.set("preview", preview!.fingerprint);
    return `/products/pricing?${params}`;
  }
  return <main data-ui-page="products" className="mx-auto max-w-6xl space-y-4 bg-background p-4 text-foreground sm:p-6">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
      <div>
        <Link href="/products" className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline">← Ürünlere dön</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Toplu satış fiyatı</h1>
        <p className="mt-1 text-sm text-muted-foreground">Tüm kataloğa veya seçtiğiniz ürünlere zam, indirim ve hedef marj uygulayın.</p>
      </div>
      <Link href="/products/labels" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">Raf etiketleri</Link>
    </header>
    {Object.hasOwn(messages, error) && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{messages[error]}</p>}
    {query.saved === "1" && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Fiyat değişiklikleri kaydedildi. Ürün detayında fiyat geçmişini inceleyebilirsiniz. <Link className="font-semibold underline" href={/^[a-f0-9]{64}$/.test(field("batch")) ? "/products/labels?batch=" + field("batch") : "/products/labels?changed=1"}>Değişen ürünlerin etiketlerini oluştur</Link></p>}
    <form aria-labelledby="price-rule-title" className="grid items-end gap-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 sm:p-5">
      <h2 id="price-rule-title" className="font-semibold sm:col-span-2">Ürün kapsamı</h2>
      {input.ids.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm sm:col-span-2">
        <p><strong>{input.ids.length} seçili ürün</strong> · yalnızca mağazanıza ait aktif ve diğer filtrelere uyan ürünler</p>
        <Link href="/products/pricing" className="font-semibold underline">Seçimi temizle</Link>
        {input.ids.map((id, index) => <input key={index} type="hidden" name="ids" value={id} />)}
      </div>}
      <label className="flex min-h-11 items-center gap-3 rounded-lg border border-border p-3 text-sm sm:col-span-2">
        <input type="checkbox" className="size-5 shrink-0 accent-emerald-700" name="all" value="1" defaultChecked={input.all === "1"} />
        <span><strong>Tüm aktif ürünler ({activeCount.toLocaleString("tr-TR")})</strong><br/><span className="text-xs text-muted-foreground">Kapsamı daraltmak için aşağıdaki filtreleri kullanabilirsiniz. Seçili ürünler ve diğer filtreler birlikte uygulanır.</span></span>
      </label>
      <p id="price-scope" className="text-sm text-muted-foreground sm:col-span-2">Kategori, geçmiş alış tedarikçisi ve mevcut satış fiyatı aralığı isteğe bağlıdır. Kapsam belirtilmezse hiçbir fiyat işlemi yapılmaz.</p>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Kategori <select className={fieldClass} name="category" aria-describedby="price-scope" defaultValue={input.category}><option value="">Tümü</option>{categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Geçmiş alış tedarikçisi <select className={fieldClass} name="supplier" aria-describedby="price-scope" defaultValue={input.supplier}><option value="">Tümü</option>{suppliers.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">En düşük mevcut fiyat (TL) <input className={fieldClass} name="minPrice" placeholder="Sınır yok" inputMode="decimal" defaultValue={input.minPrice}/></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">En yüksek mevcut fiyat (TL) <input className={fieldClass} name="maxPrice" placeholder="Sınır yok" inputMode="decimal" defaultValue={input.maxPrice}/></label>
      <h2 className="border-t border-border pt-4 font-semibold sm:col-span-2">Fiyat kuralı</h2>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">İşlem <select className={fieldClass} name="mode" defaultValue={input.mode}><option value="change">Yüzdelik zam / indirim</option><option value="amount">Sabit tutar (TL) zam / indirim</option><option value="margin">Hedef brüt marj (%)</option></select></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Değer (yüzde veya TL) <input className={fieldClass} name="percent" placeholder="Örn. 12,5 veya -10" aria-describedby="rate-hint" inputMode="decimal" defaultValue={input.percent} required /></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Yukarı yuvarlama (TL) <select className={fieldClass} name="rounding" defaultValue={input.rounding}>{["0.01", "0.05", "0.10", "0.50", "1.00"].map(value => <option key={value} value={value}>{value.replace(".", ",")}</option>)}</select></label>
      <button className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Önizle</button>
      <p id="rate-hint" className="text-xs leading-5 text-muted-foreground sm:col-span-2">
        Fiyatı düşürmek için negatif değer girin. Hedef kâr marjı KDV hariç satış ve kayıtlı ortalama stok maliyeti üzerinden hesaplanır; ortalama maliyet yoksa mevcut alış fiyatı kullanılır. Hedef marj 0–99,99 aralığında olmalıdır. Önizleme fiyatları değiştirmez.
      </p>
    </form>
    {preview && <section aria-labelledby="price-preview-title" className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h2 id="price-preview-title" className="border-b border-border pb-3 font-semibold">Fiyat önizlemesi · {preview.rows.length.toLocaleString("tr-TR")} ürün</h2>
      {preview.rows.length === 0 ? (
        <p role="status" className="rounded-xl border border-dashed p-4 text-sm">Bu filtrelere uyan ürün bulunamadı.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div className="rounded-lg border border-border p-3"><p className="text-muted-foreground">Artacak</p><p className="mt-1 text-lg font-semibold tabular-nums">{increased.toLocaleString("tr-TR")}</p></div>
            <div className="rounded-lg border border-border p-3"><p className="text-muted-foreground">Azalacak</p><p className="mt-1 text-lg font-semibold tabular-nums">{(changed.length-increased).toLocaleString("tr-TR")}</p></div>
            <div className="rounded-lg border border-border p-3"><p className="text-muted-foreground">Değişmeyecek</p><p className="mt-1 text-lg font-semibold tabular-nums">{(preview.rows.length-changed.length-skipped).toLocaleString("tr-TR")}</p></div>
            <div className="rounded-lg border border-border p-3"><p className="text-muted-foreground">Atlanacak</p><p className="mt-1 text-lg font-semibold tabular-nums">{skipped.toLocaleString("tr-TR")}</p></div>
          </div>
          <ul className="divide-y rounded-xl border border-border bg-card text-sm">
            {rows.map(row => (
              <li className="grid items-center gap-3 p-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]" key={row.id}>
                <span className="font-medium [overflow-wrap:anywhere]">{row.name}</span>
                <span className="tabular-nums">
                  <span className="sr-only">Mevcut fiyat: </span>{row.previous} TL
                  <span aria-hidden="true"> → </span>
                  {row.next ? <strong><span className="sr-only">Yeni fiyat: </span>{row.next} TL</strong> : "Atlanacak (maliyet bilinmiyor veya fiyat geçersiz)"}
                  {row.change !== null && <span className="block text-xs text-muted-foreground">Değişim: %{row.change}</span>}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  Maliyet: {new Decimal(row.cost).gt(0) ? `${row.cost} TL` : "Bilinmiyor"} · KDV: %{row.vat}<br/>
                  Marj: {row.oldMargin === null ? "—" : `%${row.oldMargin}`} → {row.newMargin === null ? "—" : `%${row.newMargin}`}
                </span>
              </li>
            ))}
          </ul>
          {pageCount > 1 && <nav aria-label="Önizleme sayfaları" className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{((page-1)*PAGE_SIZE+1).toLocaleString("tr-TR")}–{Math.min(page*PAGE_SIZE, preview.rows.length).toLocaleString("tr-TR")} / {preview.rows.length.toLocaleString("tr-TR")}</span>
            <div className="flex items-center gap-2">
              {page > 1 && <Link className="rounded-lg border px-3 py-2 hover:bg-muted" href={previewPageHref(page-1)}>Önceki</Link>}
              <span>{page} / {pageCount}</span>
              {page < pageCount && <Link className="rounded-lg border px-3 py-2 hover:bg-muted" href={previewPageHref(page+1)}>Sonraki</Link>}
            </div>
          </nav>}
        </>
      )}
      {changed.length > 0 && <form action={applyBulkPrices.bind(null, input, preview.fingerprint)} className="grid gap-3 rounded-xl border border-border bg-card p-4">
        <p className="text-sm"><strong>{changed.length.toLocaleString("tr-TR")} ürünün</strong> fiyatı değişecek. Onay, tüm önizleme kapsamını içerir; sadece bu sayfadaki ürünleri değil.</p>
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Değişiklik nedeni <input className={fieldClass} name="reason" maxLength={300} required /></label>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input className="size-5 shrink-0 accent-emerald-700" type="checkbox" name="confirm" required /> Önizlemedeki fiyatları onaylıyorum</label>
        <button className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Değişiklikleri kaydet</button>
      </form>}
    </section>}
  </main>;
}
