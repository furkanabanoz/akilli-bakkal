import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { getInventoryInsights } from "@/lib/inventory-insights-query";

export const dynamic = "force-dynamic";

export default async function InventoryAnalysisPage({ searchParams }: { searchParams: Promise<{ q?: string; category?: string; page?: string }> }) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const search = await searchParams;
  const parsedPage = Number(search.page || 1);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 && parsedPage <= 100_000 ? parsedPage : 1;
  const q = (search.q || "").slice(0, 120), categoryId = (search.category || "").slice(0, 100);
  const [result, categories] = await Promise.all([
    getInventoryInsights(prisma, user.storeId, { page, q, categoryId }),
    prisma.category.findMany({ where: { storeId: user.storeId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const href = (next: number) => `/products/analysis?${new URLSearchParams({ q, category: categoryId, page: String(next) })}`;
  const money = (value: string) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(Number(value));
  return <main className="mx-auto max-w-7xl space-y-4 p-4">
    <Link href="/products" className="text-sm underline">Ürünlere dön</Link>
    <h1 className="text-xl font-semibold">Stok ve satış hızı</h1>
    <p className="text-sm text-muted-foreground">Son 7/30/90 takvim günü, Türkiye gün sınırlarına göre; iadeler kendi satış satırından düşülür, iptaller hariçtir. Yalnızca kayıtlı veriler kullanılır. Bu ekran stok veya satın alma işlemi oluşturmaz.</p>
    <form className="flex flex-wrap gap-2"><input name="q" defaultValue={q} aria-label="Ürün veya barkod" placeholder="Ürün veya barkod" className="rounded border bg-background p-2" /><select name="category" defaultValue={categoryId} aria-label="Kategori" className="rounded border bg-background p-2"><option value="">Tüm kategoriler</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select><button className="rounded border px-3 py-2">Filtrele</button></form>
    <div className="overflow-x-auto rounded border"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="p-2">Ürün</th><th>Stok / min.</th><th>Net miktar 7 / 30 / 90 gün</th><th>Günlük hız (30 gün)</th><th>Stok karşılama</th><th>Hareketsiz stok</th><th>Kayıtlı stok değeri</th></tr></thead><tbody>
      {result.rows.map(({ product, sales, historyDays, insight }) => <tr key={product.id} className="border-b align-top">
        <td className="p-2"><Link href={`/products/${product.id}`} className="underline">{product.name}</Link><small className="block text-muted-foreground">{product.unit} · {product.category?.name || "Kategorisiz"}</small></td>
        <td className="py-2">{product.inventory?.quantity.toString() ?? "Stok kaydı yok"} / {product.minStock.toString()}{insight && insight.minimumShortfall !== "0" && <small className="block text-amber-600">Minimuma eksik: {insight.minimumShortfall}</small>}</td>
        <td className="py-2">{sales.invalid ? "İade miktarı tutarsız; inceleyin" : `${sales.sold7} / ${sales.sold30} / ${sales.sold90}`}</td>
        <td className="py-2">{!insight ? "Veri incelemesi gerekli" : insight.daily30 === null ? `Yetersiz geçmiş (${historyDays} gün)` : insight.daily30}</td>
        <td className="py-2">{insight?.coverDays !== null && insight?.coverDays !== undefined ? `Yaklaşık ${insight.coverDays} gün` : "Tahmin yok"}</td>
        <td className="py-2">{insight?.dormantDays ? `Kayıtlarda son ${insight.dormantDays} gün net satış yok` : historyDays < 30 ? "Yetersiz geçmiş" : "—"}</td>
        <td className="py-2">{insight?.inventoryValue !== null && insight?.inventoryValue !== undefined ? money(insight.inventoryValue) : "Değerleme bilinmiyor"}</td>
      </tr>)}
    </tbody></table>{result.rows.length === 0 && <p className="p-3 text-sm">Eşleşen aktif ürün bulunamadı.</p>}</div>
    <p className="rounded border p-3 text-sm">Kesin sipariş önerisi için ürün bazında tedarik süresi, güvenlik stoğu ve açık sipariş miktarı doğrulanmalıdır. Bu veriler henüz bağlı olmadığından otomatik sipariş veya kesin tükenme tarihi üretilmez. Stok karşılama yalnızca yeterli geçmişteki net satış hızıyla basit tahmindir; mevsimsellik iddiası yoktur.</p>
    <nav aria-label="Stok analizi sayfaları" className="flex justify-between text-sm">{page > 1 ? <Link href={href(page - 1)} className="underline">Önceki</Link> : <span />}{result.hasNext && <Link href={href(page + 1)} className="underline">Sonraki</Link>}</nav>
  </main>;
}
