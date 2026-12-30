import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { growthSegments, parseGrowthSegment, loadCustomerGrowth, loadCustomerPreferences, GROWTH_PAGE_SIZE, type GrowthSegment } from "@/lib/customer-growth";
import { assignCustomerGroup } from "./actions";
import { BulkSelection } from "./bulk-selection";

export const dynamic = "force-dynamic";
const path = "/customers/growth";
const inputClass = "min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm";
const buttonClass = "inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted";
const labels = Object.fromEntries(growthSegments) as Record<GrowthSegment, string>;
const explanations: Record<GrowthSegment, string> = {
  all: "Arşivlenmemiş tüm müşteriler.",
  regular: "Son 30 günde alışveriş yapmış ve 90 günde en az üç geçerli fişi olanlar.",
  new: "İlk ve tek geçerli fişi son 30 günde olanlar.",
  occasional: "Son 30 günde alışveriş yapmış, yeni veya düzenli grubuna girmeyenler.",
  cooling: "Son geçerli alışverişi 30–90 gün önce olanlar.",
  inactive: "Son geçerli alışverişi 90 günden eski olanlar.",
  none: "Henüz geçerli satış kaydı olmayanlar.",
};
function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}
function href(segment: GrowthSegment, q: string, page = 1, customer = "") {
  const params = new URLSearchParams({ segment });
  if (q) params.set("q", q);
  if (page > 1) params.set("page", String(page));
  if (customer) params.set("customer", customer);
  return path + "?" + params.toString();
}
const dateLabel = (date: Date) => new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "medium" }).format(date);
const moneyLabel = (value: string) => {
  const [whole, fraction = "00"] = value.split(".");
  return "₺" + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + fraction.padEnd(2, "0");
};

export default async function CustomerGrowthPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], path);
  const params = await searchParams;
  const segment = parseGrowthSegment(param(params.segment));
  const query = param(params.q).trim().slice(0, 100);
  const customerId = param(params.customer).slice(0, 200);
  const now = new Date();
  const [data, selected] = await Promise.all([
    loadCustomerGrowth(user.storeId, { segment, query, page: Number(param(params.page)) }, now),
    customerId ? prisma.customer.findFirst({ where: { id: customerId, storeId: user.storeId, active: true }, select: { id: true, name: true } }) : null,
  ]);
  const preferences = selected ? await loadCustomerPreferences(user.storeId, selected.id, now) : [];
  const pageCount = Math.max(1, Math.ceil(data.total / GROWTH_PAGE_SIZE));
  const saved = Number(param(params.saved));
  return <main data-ui-page="business" className="mx-auto max-w-6xl min-w-0 space-y-5 px-3 py-5 sm:px-6 [overflow-wrap:anywhere]">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
      <div>
        <Link href="/customers" className="inline-flex min-h-10 items-center text-sm underline-offset-4 hover:underline">← Müşteri hesapları</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Müşteri büyüme merkezi</h1>
        <p className="mt-1 text-sm text-muted-foreground">Düzenli müşterileri tanıyın, geri kazanılabilecek müşterileri bulun ve gruplarınızı oluşturun.</p>
      </div>
      <Link href="/products/campaigns" className={buttonClass}>Genel kampanyaları yönet</Link>
    </header>
    {params.error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">{params.error === "conflict" ? "Seçilen müşterilerden biri artık uygun değil. Hiçbir grup değiştirilmedi; listeyi yeniden kontrol edin." : "En az bir müşteriyi seçin ve en fazla 80 karakterlik grup adı girin."}</p>}
    {Number.isInteger(saved) && saved > 0 && saved <= 25 && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">{saved} müşteri grubu kaydedildi.</p>}
    <form action={path} method="GET" role="search" className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="segment" value={segment} />
      <label className="min-w-0 flex-1 text-sm font-medium">Müşteri veya grup ara<input type="search" name="q" defaultValue={query} className={inputClass + " mt-1"} placeholder="Ad, telefon veya grup" maxLength={100} /></label>
      <button className={buttonClass}>Ara</button>
      {query && <Link href={href(segment, "")} className={buttonClass}>Temizle</Link>}
    </form>
    <nav aria-label="Alışveriş davranışları" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {growthSegments.map(([key, label]) => <Link key={key} href={href(key, query)} aria-current={segment === key ? "page" : undefined}
        className={"rounded-xl border p-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 " + (segment === key ? "border-emerald-700 bg-emerald-700 text-white" : "border-border bg-card hover:bg-muted")}>
        <span className="block text-sm font-medium">{label}</span><span className="mt-1 block text-2xl font-semibold tabular-nums">{data.counts[key]}</span>
      </Link>)}
    </nav>
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold">{labels[segment]} · {data.total} müşteri</h2>
      <p className="mt-1 text-sm text-muted-foreground">{explanations[segment]} Segmentler otomatik hesaplanır; kayıtlı müşteri gruplarını değiştirmez.</p>
      {data.rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Bu filtreye uygun müşteri bulunamadı.</p> :
      <form action={assignCustomerGroup}>
        <div className="mt-4 flex flex-wrap items-end gap-3 rounded-lg bg-muted/50 p-3">
          <label className="min-w-0 flex-1 text-sm font-medium">Seçilen gruplandırılmamış müşterilere grup ata<input name="group" maxLength={80} required placeholder="Örn. Düzenli müşteriler" className={inputClass + " mt-1"} /></label>
          <button type="submit" className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800">Gruba ekle</button>
          <BulkSelection />
          <p className="w-full text-xs text-muted-foreground">Yalnızca seçtikleriniz kaydedilir. Mevcut bir grup veya kredi koşulları değiştirilmez.</p>
        </div>
        <div className="mt-3 overflow-x-auto" role="region" aria-label="Müşteri alışveriş listesi" tabIndex={0}>
          <table className="w-full text-left text-sm min-w-[640px]">
            <thead className="text-xs text-muted-foreground"><tr className="border-b border-border">
              <th scope="col" className="p-2">Seç</th><th scope="col" className="p-2">Müşteri / grup</th><th scope="col" className="p-2">Son alışveriş</th><th scope="col" className="p-2 text-right">90 gün fiş</th><th scope="col" className="p-2 text-right">90 gün net alışveriş</th><th scope="col" className="p-2">İşlem</th>
            </tr></thead>
            <tbody>{data.rows.map(row => <tr key={row.id} className="border-b border-border last:border-0 hover:bg-muted/40">
              <td className="p-2"><input type="checkbox" className="size-5 accent-emerald-700 disabled:opacity-40" name="customerId" value={row.id} disabled={Boolean(row.customerGroup)} aria-label={row.name + " müşterisini seç"} /></td>
              <td className="p-2"><Link href={"/customers/" + encodeURIComponent(row.id)} className="font-semibold hover:underline">{row.name}</Link><span className="block text-xs text-muted-foreground">{labels[row.segment]} · {row.customerGroup || "Grupsuz"}</span></td>
              <td className="p-2">{row.lastPurchase ? dateLabel(row.lastPurchase) : "—"}</td><td className="p-2 text-right tabular-nums">{row.receipts90}</td><td className="p-2 text-right font-semibold tabular-nums">{moneyLabel(row.net90.toFixed(2))}</td>
              <td className="p-2"><Link href={href(segment, query, data.page, row.id) + "#preferences"} className="inline-flex min-h-10 items-center font-medium text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400">Ürün tercihleri</Link></td>
            </tr>)}</tbody>
          </table>
        </div>
      </form>}
      <p className="mt-3 text-xs text-muted-foreground">90 günlük geçerli satış fişlerinden bu fişlere ait işlenmiş iadeler düşülür. İptal ve tamamen iade edilen satışlar hariçtir. Bu tutar tahsilat veya muhasebe geliri değildir; kayıtsız müşteri satışları dahil edilmez.</p>
      <nav aria-label="Sayfalar" className="mt-4 flex items-center justify-between gap-2">
        {data.page > 1 ? <Link className={buttonClass} href={href(segment, query, data.page - 1)}>Önceki</Link> : <span />}
        <span className="text-sm text-muted-foreground">Sayfa {data.page} / {pageCount}</span>
        {data.page < pageCount ? <Link className={buttonClass} href={href(segment, query, data.page + 1)}>Sonraki</Link> : <span />}
      </nav>
    </section>
    {customerId && <section id="preferences" className="scroll-mt-24 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">{selected ? selected.name + " · Ürün tercihleri" : "Müşteri bulunamadı"}</h2><Link href={href(segment, query, data.page)} className="text-sm underline">Kapat</Link></div>
      {selected && <><p className="mt-1 text-sm text-muted-foreground">Son 90 gündeki, tamamen iade edilmemiş aktif ürünler; fiş sayısına göre.</p>
      {preferences.length ? <ul className="mt-3 divide-y divide-border">{preferences.map(product => <li key={product.id} className="flex items-center justify-between gap-3 py-3 text-sm"><Link href={"/products/" + encodeURIComponent(product.id)} className="font-medium hover:underline">{product.name}</Link><span className="shrink-0 tabular-nums text-muted-foreground">{product.receipts} fiş</span></li>)}</ul> : <p className="mt-4 text-sm text-muted-foreground">Henüz ürün tercihi verisi bulunmuyor.</p>}</>}
    </section>}
  </main>;
}
