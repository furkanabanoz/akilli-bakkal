import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { changedSalePriceProductIds, recentPriceCutoff } from "@/lib/label-price-changes";
import { retailBarcodeModules } from "@/lib/label-barcode";
import type { Prisma } from "@/generated/prisma/client";
import LabelSelection from "./label-selection";
import { prisma } from "@/lib/prisma";
import PrintButton from "../../sales/history/[id]/print-button";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const currency = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const units = { PIECE: "adet", KG: "kg", GRAM: "g", LITER: "L", METER: "m" };

function dimension(value: string | string[] | undefined, min: number, max: number, fallback: number) {
  const number = typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

export default async function ProductLabels({ searchParams }: Props) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  const ids = [...new Set([params.ids ?? []].flat())].filter(id => id.length <= 200).slice(0, 100);
  const PAGE_SIZE = 50;
  const requestedPage = dimension(params.page, 1, 100000, 1);
  const category = typeof params.category === "string" ? params.category.slice(0, 200) : "";
  const changedRanges = { hour: 1, "1": 24, "7": 168, "30": 720 } as const;
  const changed = typeof params.changed === "string" && Object.hasOwn(changedRanges, params.changed) ? params.changed as keyof typeof changedRanges : "";
  const rawBatch = typeof params.batch === "string" ? params.batch : "";
  const batch = /^[a-f0-9]{64}$/.test(rawBatch) ? rawBatch : "";
  const events = (changed || batch) && !ids.length ? await prisma.auditEvent.findMany({
    where: { storeId: user.storeId, action: { startsWith: "PRODUCT_PRICE:" },
      ...(batch ? { details: { contains: `"batchId":"${batch}"` } } : changed ? { createdAt: { gte: recentPriceCutoff(changedRanges[changed]) } } : {}) },
    select: { action: true, details: true }, orderBy: { createdAt: "desc" }, take: 30001,
  }) : [];
  const tooManyChanges = events.length > 30000;
  const changedIds = tooManyChanges ? [] : changedSalePriceProductIds(events, batch || undefined);
  const copies = dimension(params.copies, 1, 5, 1);
  const width = dimension(params.width, 40, 100, 58);
  const height = dimension(params.height, 30, 100, 40);
  const thermal = params.format === "thermal";
  const select = {
    id: true, name: true, salePrice: true, unit: true, updatedAt: true,
    category: { select: { name: true } },
    barcodes: { orderBy: { createdAt: "asc" as const }, take: 1, select: { barcode: true }, where: { storeId: user.storeId, package: null } },
  } as const;
  const where: Prisma.ProductWhereInput = {
    storeId: user.storeId, active: true,
    ...(ids.length ? { id: { in: ids } } : {
      ...(category ? { categoryId: category === "uncategorized" ? null : category } : {}),
      ...(changed || rawBatch ? { id: { in: changedIds } } : {}),
      ...(q ? { OR: [
        { name: { contains: q, mode: "insensitive" } },
        { barcodes: { some: { storeId: user.storeId, barcode: { contains: q } } } },
      ] } : {}),
    }),
  };
  const [total, categories] = await Promise.all([
    prisma.product.count({ where }),
    ids.length ? Promise.resolve([]) : prisma.category.findMany({
      where: { storeId: user.storeId }, select: { id: true, name: true }, orderBy: { name: "asc" },
    }),
  ]);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const products = await prisma.product.findMany({
    where, orderBy: [{ name: "asc" }, { id: "asc" }],
    take: ids.length ? 100 : PAGE_SIZE, skip: ids.length ? 0 : (page - 1) * PAGE_SIZE,
    select,
  });
  const pageUrl = (nextPage: number) => {
    const next = new URLSearchParams();
    if (q) next.set("q", q);
    if (category) next.set("category", category);
    if (changed) next.set("changed", changed);
    if (batch) next.set("batch", batch);
    next.set("page", String(nextPage));
    return `/products/labels?${next}`;
  };
  return <main data-ui-page="products" className="mx-auto max-w-5xl space-y-4 bg-background p-4 text-foreground print:p-0">
    <div className="space-y-3 print:hidden">
      <header className="border-b border-border pb-4">
        <Link href="/products" className="inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline">← Ürünlere dön</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Raf etiketleri</h1>
        <p className="mt-1 text-sm text-muted-foreground">{ids.length ? "Yazdırmadan önce etiketleri kontrol edin." : "Ürünleri seçin ve A4 veya termal etiket hazırlayın."}</p>
      </header>
      {!ids.length ? <>
        <form className="flex flex-wrap gap-2 rounded-lg border bg-card p-3" role="search">
          {batch && <input type="hidden" name="batch" value={batch} />}
          <input name="q" defaultValue={q} aria-label="Ürün veya barkod" placeholder="Ürün adı veya barkod"
            maxLength={120} className="min-h-10 min-w-0 flex-1 rounded-md border bg-background px-3" />
          <select name="category" aria-label="Kategori" defaultValue={category} className="min-h-10 max-w-full rounded-md border bg-background px-2">
            <option value="">Tüm kategoriler</option>
            <option value="uncategorized">Kategorisiz</option>
            {categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          {!batch && <select name="changed" aria-label="Satış fiyatı değişenler" defaultValue={changed} className="min-h-10 max-w-full rounded-md border bg-background px-2">
            <option value="">Tüm fiyatlar</option><option value="hour">Son 1 saatte değişen fiyatlar</option><option value="1">Son 24 saatte değişen fiyatlar</option><option value="7">Son 7 günde değişen fiyatlar</option><option value="30">Son 30 günde değişen fiyatlar</option>
          </select>}
          <button className="rounded-md border px-4 font-medium">Ara</button>
          {(q || category || changed || batch) && <Link href="/products/labels" className="inline-flex min-h-10 items-center rounded-md border px-3">Temizle</Link>}
        </form>
        {batch && <p className="rounded-lg border border-emerald-500/30 p-3 text-sm">Yalnızca seçili toplu fiyat işleminde fiyatı değişen aktif ürünler gösteriliyor.</p>}
        {rawBatch && !batch && <p role="alert" className="text-sm text-red-600">Geçersiz fiyat işlem bağlantısı.</p>}
        {tooManyChanges && <p role="alert" className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">Seçilen dönemde çok fazla fiyat kaydı var. Eksik sonuç göstermemek için daha kısa bir dönem seçin.</p>}
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm" aria-label="Etiket sayfaları">
          <span>{total.toLocaleString("tr-TR")} aktif ürün · Sayfa {page} / {pageCount}</span>
          <nav className="flex gap-2" aria-label="Sayfalama">
            {page > 1 && <Link href={pageUrl(page - 1)} className="rounded-md border px-3 py-2">Önceki</Link>}
            {page < pageCount && <Link href={pageUrl(page + 1)} className="rounded-md border px-3 py-2">Sonraki</Link>}
          </nav>
        </div>
        {products.length > 0 && <LabelSelection key={pageUrl(page)} products={products.map(product => ({
          id: product.id, name: product.name, price: currency.format(Number(product.salePrice)),
          category: product.category?.name ?? null, barcode: product.barcodes[0]?.barcode,
        }))} width={width} height={height} thermal={thermal} />}
      </> : <>
        <p className="text-sm">{products.length} ürün · {products.length * copies} etiket</p>
        {products.length !== ids.length && <p role="alert" className="rounded-md border p-3 text-sm">Bazı seçili ürünler artık aktif değil veya bu mağazaya ait değil; yalnızca geçerli ürünler gösteriliyor.</p>}
        {products.length > 0 && <div className="flex flex-wrap items-center gap-2">
          <PrintButton />
          <form className="flex flex-wrap items-end gap-2">
            {products.map(product => <input key={product.id} type="hidden" name="ids" value={product.id} />)}
            <label className="grid gap-1 text-xs">Şablon <select name="format" defaultValue={thermal ? "thermal" : "a4"} className="min-h-10 rounded border bg-background px-2"><option value="a4">A4</option><option value="thermal">Termal</option></select></label>
            <label className="grid gap-1 text-xs">Genişlik (mm) <input className="min-h-10 w-24 rounded border bg-background p-2" name="width" type="number" min="40" max="100" defaultValue={width} /></label>
            <label className="grid gap-1 text-xs">Yükseklik (mm) <input className="min-h-10 w-24 rounded border bg-background p-2" name="height" type="number" min="30" max="100" defaultValue={height} /></label>
            <label className="grid gap-1 text-xs">Ürün başına adet <input className="min-h-10 w-24 rounded border bg-background p-2" name="copies" type="number" min="1" max="5" defaultValue={copies} /></label>
            <button className="min-h-10 rounded border px-3 text-sm">Önizlemeyi güncelle</button>
          </form>
          <Link href="/products/labels" className="min-h-10 rounded border px-3 py-2 text-sm">Yeni ürün seç</Link>
        </div>}
      </>}
    </div>
    {ids.length > 0 && <>
      <style>{`@page { size: ${thermal ? `${width}mm ${height}mm` : "A4"}; margin: ${thermal ? "0" : "8mm"}; }
        @media print { .retail-label { break-inside: avoid; ${thermal ? "break-after: page;" : ""} } }`}</style>
      <div aria-label="Etiket önizlemesi" className={thermal ? "space-y-2 overflow-x-auto print:space-y-0 print:overflow-visible" : "grid gap-2 min-[360px]:grid-cols-2 sm:grid-cols-3 print:grid-cols-3"}>
        {products.flatMap(product => Array.from({ length: copies }, (_, copy) => {
          const barcode = product.barcodes[0]?.barcode;
          const modules = barcode ? retailBarcodeModules(barcode) : null;
          return <article key={`${product.id}:${copy}`} className="retail-label overflow-hidden rounded border bg-white p-2 text-black"
            style={thermal ? { width: `${width}mm`, height: `${height}mm` } : undefined}>
            <p className="font-semibold">{product.name}</p>
            <p>{currency.format(Number(product.salePrice))} / {units[product.unit]}</p>
            {product.category && <p className="text-xs">{product.category.name}</p>}
            {modules && <div aria-hidden className="mx-auto mt-1 flex h-6 max-w-36 border-x-[3mm] border-white">
              {[...modules].map((bit, index) => <span key={index} className={bit === "1" ? "flex-1 border-[0.3px] border-black" : "flex-1"} />)}
            </div>}
            {barcode && <p className="text-center font-mono text-xs">{barcode}</p>}
            <p className="text-xs">Ürün güncelleme: {product.updatedAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</p>
          </article>;
        }))}
      </div>
    </>}
    {!products.length && <p className="rounded-lg border bg-card p-5 text-sm text-muted-foreground">Etikete uygun ürün bulunamadı.</p>}
  </main>;
}
