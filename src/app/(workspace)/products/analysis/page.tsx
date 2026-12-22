import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { getInventoryInsights } from "@/lib/inventory-insights-query";

export const dynamic = "force-dynamic";

export default async function InventoryAnalysisPage({ searchParams }: { searchParams: Promise<{ q?: string; category?: string; page?: string; lead?: string; safety?: string }> }) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const search = await searchParams;
  const parsedPage = Number(search.page || 1);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 && parsedPage <= 100_000 ? parsedPage : 1;
  const q = (search.q || "").slice(0, 120), categoryId = (search.category || "").slice(0, 100);
  const lead = search.lead ?? "";
  const safety = (search.safety ?? "").replace(",", ".");
  const leadTimeDays = /^\d{1,3}$/.test(lead) && Number(lead) <= 365 ? Number(lead) : undefined;
  const safetyStock = /^\d{1,8}(\.\d{1,3})?$/.test(safety) ? safety : undefined;
  const [result, categories] = await Promise.all([
    getInventoryInsights(prisma, user.storeId, { page, q, categoryId, leadTimeDays, safetyStock }),
    prisma.category.findMany({ where: { storeId: user.storeId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const href = (next: number) => `/products/analysis?${new URLSearchParams({ q, category: categoryId, lead, safety, page: String(next) })}`;
  const money = (value: string) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(Number(value));
  return <main data-ui-page="products" className="mx-auto max-w-7xl space-y-4 bg-background p-4 text-foreground">
    <Link href="/products" className="text-sm underline">Ürünlere dön</Link>
    <h1 className="text-xl font-semibold">Stok ve satış hızı</h1>
    <p className="text-sm text-muted-foreground">Son 7/30/90 takvim günü, Türkiye gün sınırlarına göre; iadeler kendi satış satırından düşülür, iptaller hariçtir. Yalnızca kayıtlı veriler kullanılır. Bu ekran stok veya satın alma işlemi oluşturmaz.</p>
    <form className="flex flex-wrap gap-2"><input name="q" defaultValue={q} aria-label="Ürün veya barkod" placeholder="Ürün veya barkod" className="rounded border bg-background p-2" /><select name="category" defaultValue={categoryId} aria-label="Kategori" className="rounded border bg-background p-2"><option value="">Tüm kategoriler</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select><button className="rounded border px-3 py-2">Filtrele</button></form>
    <form className="flex flex-wrap gap-3">
      <input type="hidden" name="q" value={q} /><input type="hidden" name="category" value={categoryId} />
      <label>Tedarik süresi (gün) <input name="lead" type="number" min="0" max="365" defaultValue={lead} required /></label>
      <label>Güvenlik stoğu (temel birim) <input name="safety" inputMode="decimal" defaultValue={safety} required /></label>
      <button className="rounded border px-3 py-2">Sipariş önerilerini hesapla</button>
    </form>
    <div className="overflow-x-auto rounded border"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="p-2">Ürün</th><th>Stok / min.</th><th>Net miktar 7 / 30 / 90 gün</th><th>Günlük hız (30 gün)</th><th>Stok karşılama</th><th>Hareketsiz stok</th><th>Kayıtlı stok değeri</th><th>Açık sipariş / öneri</th></tr></thead><tbody>
      {result.rows.map(({ product, sales, historyDays, insight, pendingQuantity }) => <tr key={product.id} className="border-b align-top">
        <td className="p-2"><Link href={`/products/${product.id}`} className="underline">{product.name}</Link><small className="block text-muted-foreground">{product.unit} · {product.category?.name || "Kategorisiz"}</small></td>
        <td className="py-2">{product.inventory?.quantity.toString() ?? "Stok kaydı yok"} / {product.minStock.toString()}{insight && insight.minimumShortfall !== "0" && <small className="block text-amber-600">Minimuma eksik: {insight.minimumShortfall}</small>}</td>
        <td className="py-2">{sales.invalid ? "İade miktarı tutarsız; inceleyin" : `${sales.sold7} / ${sales.sold30} / ${sales.sold90}`}</td>
        <td className="py-2">{!insight ? "Veri incelemesi gerekli" : insight.daily30 === null ? `Yetersiz geçmiş (${historyDays} gün)` : insight.daily30}</td>
        <td className="py-2">{insight?.coverDays !== null && insight?.coverDays !== undefined ? `Yaklaşık ${insight.coverDays} gün` : "Tahmin yok"}</td>
        <td className="py-2">{insight?.dormantDays ? `Kayıtlarda son ${insight.dormantDays} gün net satış yok` : historyDays < 30 ? "Yetersiz geçmiş" : "—"}</td>
        <td className="py-2">{insight?.inventoryValue !== null && insight?.inventoryValue !== undefined ? money(insight.inventoryValue) : "Değerleme bilinmiyor"}</td>
        <td className="py-2">{pendingQuantity} açık{insight?.recommendedQuantity !== null && insight?.recommendedQuantity !== undefined &&
          <div>{insight.recommendedQuantity} öneri {Number(insight.recommendedQuantity) > 0 &&
            <Link className="underline" href={`/purchases/orders?${new URLSearchParams({ product: product.id, quantity: insight.recommendedQuantity })}`}>Taslak hazırla</Link>}</div>}
        </td>
      </tr>)}
    </tbody></table>{result.rows.length === 0 && <p className="p-3 text-sm">Eşleşen aktif ürün bulunamadı.</p>}</div>
    <p className="rounded border p-3 text-sm">Öneri, yalnızca yeterli satış geçmişi ve girilen tedarik süresi/güvenlik stoğuyla hesaplanır. Tarihsiz, gecikmiş veya süre dışında beklenen teslimatlar öneriden düşülmez. Taslak bağlantısı otomatik sipariş oluşturmaz.</p>
    <nav aria-label="Stok analizi sayfaları" className="flex justify-between text-sm">{page > 1 ? <Link href={href(page - 1)} className="underline">Önceki</Link> : <span />}{result.hasNext && <Link href={href(page + 1)} className="underline">Sonraki</Link>}</nav>
  </main>;
}
