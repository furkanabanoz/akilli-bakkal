import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { changeCountAction } from "../actions";
import { countMessages } from "../messages";

export const dynamic = "force-dynamic";

export default async function StockCountPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; error?: string }> }) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const count = await prisma.stockCount.findFirst({
    where: { id, storeId: user.storeId },
    include: { approvedBy: { select: { name: true } }, lines: {
      where: { product: { storeId: user.storeId } },
      include: { product: { include: { barcodes: { where: { storeId: user.storeId } }, inventory: { where: { storeId: user.storeId } } } } },
      orderBy: { product: { name: "asc" } },
    } },
  });
  if (!count) notFound();
  const q = typeof search.q === "string" ? search.q.trim().toLocaleLowerCase("tr") : "";
  const lines = count.lines.filter(line => !q || line.product.name.toLocaleLowerCase("tr").includes(q) || line.product.barcodes.some(barcode => barcode.barcode.toLocaleLowerCase("tr") === q));
  const draft = count.status === "DRAFT";
  const action = changeCountAction.bind(null, count.id);
  const completed = count.lines.filter(line => line.countedQuantity !== null).length;
  return <main className="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:px-6">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b pb-4">
      <div className="min-w-0">
        <Link href="/products/counts" className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:underline">Sayımlara dön</Link>
        <h1 className="break-words text-2xl font-semibold tracking-tight">{count.title}</h1>
      </div>
      <a href={`/products/counts/${count.id}/export`} className="inline-flex min-h-11 items-center rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted">Fark raporu (CSV)</a>
    </header>
    <section aria-label="Sayım durumu" className="grid gap-2 rounded-xl border bg-card p-4">
      <p className="text-sm font-semibold tabular-nums">{completed} / {count.lines.length} ürün sayıldı</p>
      {count.lines.length > 0 && <progress aria-label="Sayılan ürünler" value={completed} max={count.lines.length} className="h-2 w-full accent-primary" />}
      <p className="text-sm text-muted-foreground">{draft ? "Taslak — gerçek stok henüz değişmedi" : count.status === "APPROVED" ? `Onaylandı · ${count.approvedBy?.name || ""}` : "İptal edildi — kayıtlar korunuyor"}</p>
    </section>
    {search.error && <p role="alert" className="rounded border border-amber-500 p-3">{countMessages[search.error] || countMessages.COUNT_SAVE_FAILED}</p>}
    <form className="flex gap-2"><input name="q" defaultValue={search.q} aria-label="Ürün adı veya barkod" placeholder="Ürün adı veya barkod" className="min-w-0 flex-1 rounded border bg-background p-2" /><button className="rounded border px-3">Bul</button><Link href={`/products/counts/${count.id}`} className="p-2 underline">Tümü</Link></form>
    {lines.length === 0 ? <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">{q ? "Aramaya uyan ürün yok." : "Bu sayımda ürün bulunmuyor."}</p> :
    <div role="region" aria-label="Stok sayımı kalemleri" tabIndex={0} className="overflow-x-auto rounded-xl border bg-card"><table className="w-full min-w-[42rem] text-left text-sm tabular-nums [&_th]:px-2 [&_th]:py-3 [&_td]:px-2"><thead className="bg-muted"><tr className="border-b"><th scope="col">Ürün</th><th scope="col">Beklenen</th><th scope="col">Güncel</th><th scope="col">Sayılan / fark</th><th scope="col">Birim maliyet</th><th scope="col">İşlem</th></tr></thead><tbody>
      {lines.slice(0, 100).map(line => <tr key={line.id} className="border-b align-top">
        <td className="p-2">{line.productNameSnapshot || line.product.name}<small className="block text-muted-foreground">{line.unitSnapshot || "Geçmiş birim bilinmiyor"} · {line.product.barcodes[0]?.barcode}</small></td>
        <td className="py-2">{line.expectedQuantity.toString()}</td><td className="py-2">{(line.product.inventory?.quantity ?? 0).toString()}{line.product.inventory && !line.product.inventory.quantity.eq(line.expectedQuantity) && <span className="block text-amber-600">Stok değişti</span>}</td>
        <td className="py-2">{draft ? <input form={`line-${line.id}`} name="countedQuantity" aria-label={`${line.product.name} sayılan miktar`} defaultValue={line.countedQuantity?.toString() || ""} inputMode="decimal" required className="w-24 rounded border bg-background p-2" /> : line.countedQuantity?.toString() || "—"}<small className="block">Fark: {line.countedQuantity?.minus(line.expectedQuantity).toString() || "—"}</small></td>
        <td className="py-2">{draft ? <input form={`line-${line.id}`} name="confirmedUnitCost" aria-label={`${line.product.name} fazla stok birim maliyeti`} defaultValue={line.confirmedUnitCost?.toString() || ""} inputMode="decimal" className="w-24 rounded border bg-background p-2" /> : line.confirmedUnitCost?.toString() || "—"}</td>
        <td className="py-2">{draft && <><form id={`line-${line.id}`} action={action}>
          <input type="hidden" name="version" value={count.version} /><input type="hidden" name="lineId" value={line.id} /><input type="hidden" name="q" value={search.q || ""} />
          <button name="action" value="save" className="rounded border px-3 py-2">Kaydet</button>
        </form><form action={action}><input type="hidden" name="version" value={count.version} /><input type="hidden" name="lineId" value={line.id} /><input type="hidden" name="q" value={search.q || ""} /><button name="action" value="recount" className="mt-1 text-xs underline">Güncel stoğu al; yeniden say</button></form></>}</td>
      </tr>)}
    </tbody></table></div>}
    {lines.length > 100 && <p className="text-sm">İlk 100 eşleşme gösteriliyor; ürün adı veya barkodla daraltın. Onay bütün {count.lines.length} ürünü kapsar.</p>}
    {draft && <div className="flex flex-wrap gap-4"><form action={action} className="space-y-2 rounded border p-3"><input type="hidden" name="version" value={count.version} /><label className="block text-sm"><input type="checkbox" name="confirmed" value="yes" required /> Bekleyen offline satışlar aktarıldı ve tüm sayım kontrol edildi; farklar stok ve muhasebeye işlensin.</label><button name="action" value="approve" className="rounded bg-primary px-4 py-2 text-primary-foreground">Sayımı onayla</button></form>
      <form action={action} className="space-y-2 rounded border p-3"><input type="hidden" name="version" value={count.version} /><label className="block text-sm"><input type="checkbox" name="confirmed" value="yes" required /> Taslağı stok değiştirmeden iptal et.</label><button name="action" value="cancel" className="rounded border px-4 py-2">Taslağı iptal et</button></form></div>}
  </main>;
}
