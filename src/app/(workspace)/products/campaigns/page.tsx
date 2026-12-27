import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { createCampaign, setCampaignActive } from "./actions";
import { CampaignForm } from "./campaign-form";

const fieldClass = "min-h-11 w-full min-w-0 rounded-lg border border-gray-300 bg-background px-3 py-2 text-base font-normal tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600 sm:text-sm";

export default async function CampaignPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; edit?: string }> }) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const search = await searchParams;
  const [products, categories, campaigns] = await Promise.all([
    prisma.product.findMany({ where: { storeId: user.storeId, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 500 }),
    prisma.category.findMany({ where: { storeId: user.storeId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.campaign.findMany({ where: { storeId: user.storeId }, include: { product: { select: { name: true } }, category: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  const selected = search.edit ? await prisma.campaign.findFirst({ where: { id: search.edit, storeId: user.storeId } }) : null;
  const localDate = (date: Date) => new Date(date.getTime() + 10_800_000).toISOString().slice(0, 16);
  return <main data-ui-page="products" className="mx-auto max-w-4xl space-y-4 bg-background p-4 text-foreground">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
      <div>
        <Link href="/products" className="inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline">← Ürünlere dön</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Kampanyalar</h1>
      </div>
      <a href="#campaign-list" className="inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium hover:bg-muted">Kayıtlı kampanyalara git</a>
    </header>
    {search.error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">Kampanya bilgilerini ve mağaza kapsamını kontrol edin.</p>}
    {search.saved && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Kampanya kaydedildi.</p>}
    <CampaignForm key={selected?.id ?? "new"} action={createCampaign} className="grid items-end gap-4 rounded-xl border bg-card p-4 shadow-sm sm:grid-cols-2 sm:p-5">
      <h2 className="font-semibold sm:col-span-2">{selected ? "Kampanyayı düzenle" : "Yeni kampanya"}</h2>
      {selected && <input type="hidden" name="campaignId" value={selected.id} />}
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold sm:col-span-2">Kampanya adı <input className={fieldClass} name="name" defaultValue={selected?.name} required maxLength={120} /></label>
      <h3 className="border-t border-border pt-3 text-sm font-semibold sm:col-span-2">Kampanya kapsamı</h3>
      <p id="campaign-scope" className="text-sm text-muted-foreground sm:col-span-2">Bir ürün veya bir kategori seçin. Diğer alanı boş bırakın.</p>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Ürün <select className={fieldClass} name="productId" aria-describedby="campaign-scope" defaultValue={selected?.productId ?? ""}><option value="">Seçilmedi</option>{products.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Kategori <select className={fieldClass} name="categoryId" aria-describedby="campaign-scope" defaultValue={selected?.categoryId ?? ""}><option value="">Seçilmedi</option>{categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <h3 className="border-t border-border pt-3 text-sm font-semibold sm:col-span-2">İndirim koşulları</h3>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Tür <select className={fieldClass} name="kind" defaultValue={selected?.kind}><option value="PERCENT">Yüzde</option><option value="FIXED">Sabit tutar</option><option value="BUY_THREE_PAY_TWO">3 al 2 öde</option><option value="SECOND_ITEM_PERCENT">İkinci ürüne yüzde</option></select></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Değer (% veya TL) <input className={fieldClass} name="value" defaultValue={selected?.value.toString() ?? "0"} inputMode="decimal" required /></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Minimum miktar <input className={fieldClass} name="minimum" defaultValue={selected?.minimumQuantity.toString() ?? "1"} inputMode="decimal" required /></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Sepet indirim sınırı (TL, isteğe bağlı) <input className={fieldClass} name="maximum" defaultValue={selected?.maximumDiscount?.toString()} inputMode="decimal" /></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Öncelik <input className={fieldClass} name="priority" type="number" defaultValue={selected?.priority ?? 0} min="-10000" max="10000" /></label>
      <h3 className="border-t border-border pt-3 text-sm font-semibold sm:col-span-2">Geçerlilik dönemi</h3>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Başlangıç (Türkiye saati) <input className={fieldClass} name="start" defaultValue={selected && localDate(selected.startsAt) || undefined} type="datetime-local" required /></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Bitiş (Türkiye saati) <input className={fieldClass} name="end" defaultValue={selected && localDate(selected.endsAt) || undefined} type="datetime-local" required /></label>
      <p className="text-xs text-muted-foreground sm:col-span-2">Bitiş tarihi ve saati başlangıçtan sonra olmalıdır.</p>
      <button className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">{selected ? "Değişiklikleri kaydet" : "Taslak oluştur"}</button>
      {selected && <Link className="py-3 text-center text-sm underline" href="/products/campaigns">Düzenlemeden vazgeç</Link>}
    </CampaignForm>
    <h2 id="campaign-list" className="scroll-mt-24 text-lg font-semibold">Kayıtlı kampanyalar</h2>
    {campaigns.length === 0 && <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Henüz kampanya yok. Yukarıdaki formdan taslak oluşturabilirsiniz.</p>}
    <ul className="empty:hidden divide-y rounded-xl border bg-card text-sm shadow-sm">
      {campaigns.map(item => (
        <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
          <span className="min-w-0 [overflow-wrap:anywhere]"><strong>{item.name}</strong> · {item.product?.name ?? item.category?.name} · {item.active ? "Etkin" : "Devre dışı"}</span>
          <div className="flex items-center gap-3">
            <Link className="py-3 underline" href={`/products/campaigns?edit=${encodeURIComponent(item.id)}`}>
              Düzenle<span className="sr-only">: {item.name}</span>
            </Link>
            <form action={setCampaignActive}>
              <input type="hidden" name="campaignId" value={item.id} />
              <button name="active" value={String(!item.active)} className="min-h-11 rounded-lg border px-3 font-semibold hover:bg-muted">
                {item.active ? "Devre dışı bırak" : "Etkinleştir"}<span className="sr-only">: {item.name}</span>
              </button>
            </form>
          </div>
        </li>
      ))}
    </ul>
  </main>;
}
