import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { retailBarcodeModules } from "@/lib/label-barcode";
import { prisma } from "@/lib/prisma";
import PrintButton from "../../sales/history/[id]/print-button";

type Props = { searchParams: Promise<{ q?: string; ids?: string | string[]; format?: string; width?: string; height?: string }> };
const currency = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const units = { PIECE: "adet", KG: "kg", GRAM: "g", LITER: "L", METER: "m" };

function dimension(value: string | undefined, min: number, max: number, fallback: number) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

export default async function ProductLabels({ searchParams }: Props) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const params = await searchParams;
  const q = (params.q ?? "").trim().slice(0, 120);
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
  return <main className="mx-auto max-w-5xl space-y-4 p-4 print:p-0">
    <div className="space-y-3 print:hidden">
      <Link href="/products" className="underline">Ürünlere dön</Link>
      <h1 className="text-xl font-semibold">Raf etiketleri</h1>
      {!ids.length ? <>
        <form className="flex gap-2">
          <input name="q" defaultValue={q} aria-label="Ürün veya barkod" className="rounded border p-1" />
          <button className="underline">Ara</button>
        </form>
        <form className="grid gap-2">
          <div className="flex flex-wrap gap-3">
            <label>Şablon <select name="format"><option value="a4">A4</option><option value="thermal">Termal</option></select></label>
            <label>Termal genişlik (mm) <input name="width" type="number" min="40" max="100" defaultValue={58} /></label>
            <label>Termal yükseklik (mm) <input name="height" type="number" min="30" max="100" defaultValue={40} /></label>
          </div>
          {products.map(product => <label key={product.id}><input type="checkbox" name="ids" value={product.id} /> {product.name}</label>)}
          <button className="justify-self-start rounded border px-3 py-1">Seçilen etiketleri hazırla</button>
        </form>
      </> : <PrintButton />}
    </div>
    {ids.length > 0 && <>
      <style>{`@page { size: ${thermal ? `${width}mm ${height}mm` : "A4"}; margin: ${thermal ? "0" : "8mm"}; }
        @media print { .retail-label { break-inside: avoid; ${thermal ? "break-after: page;" : ""} } }`}</style>
      <div className={thermal ? "space-y-2 print:space-y-0" : "grid grid-cols-2 gap-2 sm:grid-cols-3"}>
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
    {!products.length && <p>Etikete uygun ürün bulunamadı.</p>}
  </main>;
}
