import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { retailBarcodeModules } from "@/lib/label-barcode";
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
  const width = dimension(params.width, 40, 100, 58);
  const height = dimension(params.height, 30, 100, 40);
  const thermal = params.format === "thermal";
  const select = {
    id: true, name: true, salePrice: true, unit: true, updatedAt: true,
    category: { select: { name: true } },
    barcodes: { orderBy: { createdAt: "asc" as const }, take: 1, select: { barcode: true }, where: { storeId: user.storeId, package: null } },
  } as const;
  const products = await prisma.product.findMany({
    where: { storeId: user.storeId, active: true,
      ...(ids.length ? { id: { in: ids } } : q ? { OR: [
        { name: { contains: q, mode: "insensitive" } }, { barcodes: { some: { storeId: user.storeId, barcode: q } } },
      ] } : {}) },
    orderBy: [{ name: "asc" }, { id: "asc" }], take: 100, select,
  });
  return <main data-ui-page="products" className="mx-auto max-w-5xl space-y-4 bg-background p-4 text-foreground print:p-0">
    <div className="space-y-3 print:hidden">
      <header className="border-b border-border pb-4">
        <Link href="/products" className="inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline">← Ürünlere dön</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Raf etiketleri</h1>
        <p className="mt-1 text-sm text-muted-foreground">{ids.length ? "Yazdırmadan önce etiketleri kontrol edin." : "Ürünleri seçin ve A4 veya termal etiket hazırlayın."}</p>
      </header>
      {!ids.length ? <>
        <form className="flex flex-wrap gap-2 rounded-lg border bg-card p-3" role="search">
          <input name="q" defaultValue={q} aria-label="Ürün veya barkod" placeholder="Ürün adı veya barkod"
            maxLength={120} className="min-h-10 min-w-0 flex-1 rounded-md border px-3" />
          <button className="rounded-md border px-4 font-medium">Ara</button>
        </form>
        {products.length > 0 && <form aria-label="Etiketleri hazırla" className="grid gap-4 rounded-xl border border-border bg-card p-4">
          <input type="hidden" name="q" value={q} />
          <fieldset className="grid min-w-0 gap-3 border-b border-border pb-4 sm:grid-cols-3">
            <legend className="mb-2 font-semibold">Baskı şablonu</legend>
            <label>Şablon <select name="format" defaultValue={thermal ? "thermal" : "a4"} className="block min-h-10 w-full rounded-md border px-2"><option value="a4">A4</option><option value="thermal">Termal</option></select></label>
            <label>Termal genişlik (mm) <input name="width" type="number" min="40" max="100" defaultValue={width} className="block min-h-10 w-full rounded-md border px-2" /></label>
            <label>Termal yükseklik (mm) <input name="height" type="number" min="30" max="100" defaultValue={height} className="block min-h-10 w-full rounded-md border px-2" /></label>
          </fieldset>
          <fieldset>
            <legend className="mb-2 font-medium">Etiket basılacak ürünler</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {products.map(product => <label key={product.id} className="flex min-h-10 min-w-0 items-center gap-2 rounded-md p-2 hover:bg-muted">
                <input type="checkbox" name="ids" value={product.id} /><span className="min-w-0 break-words">{product.name}</span>
              </label>)}
            </div>
          </fieldset>
          <button className="min-h-10 justify-self-start rounded-md bg-primary px-4 font-medium text-primary-foreground">Seçilen etiketleri hazırla</button>
        </form>}
      </> : <PrintButton />}
    </div>
    {ids.length > 0 && <>
      <style>{`@page { size: ${thermal ? `${width}mm ${height}mm` : "A4"}; margin: ${thermal ? "0" : "8mm"}; }
        @media print { .retail-label { break-inside: avoid; ${thermal ? "break-after: page;" : ""} } }`}</style>
      <div aria-label="Etiket önizlemesi" className={thermal ? "space-y-2 overflow-x-auto print:space-y-0 print:overflow-visible" : "grid gap-2 min-[360px]:grid-cols-2 sm:grid-cols-3 print:grid-cols-3"}>
        {products.map(product => {
          const barcode = product.barcodes[0]?.barcode;
          const modules = barcode ? retailBarcodeModules(barcode) : null;
          return <article key={product.id} className="retail-label overflow-hidden rounded border bg-white p-2 text-black"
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
        })}
      </div>
    </>}
    {!products.length && <p className="rounded-lg border bg-card p-5 text-sm text-muted-foreground">Etikete uygun ürün bulunamadı.</p>}
  </main>;
}
