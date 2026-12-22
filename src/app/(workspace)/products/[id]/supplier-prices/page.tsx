import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { getSupplierPrices } from "@/lib/supplier-prices";

export default async function SupplierPricesPage({ params }: { params: Promise<{ id: string }> }) {
  const { storeId } = await requireRole(["OWNER", "MANAGER"]);
  const { id } = await params;
  const product = await prisma.product.findFirst({ where: { id, storeId }, select: { name: true, unit: true } });
  if (!product) notFound();
  const rows = await getSupplierPrices(storeId, [id]);
  return <main className="mx-auto max-w-4xl space-y-4 p-4">
    <Link href={`/products/${encodeURIComponent(id)}`} className="underline">Ürüne dön</Link>
    <header className="space-y-1">
      <h1 className="text-xl font-semibold">Tedarikçi fiyatları</h1>
      <p className="break-words text-sm text-muted-foreground">{product.name} · Son alış faturaları, KDV hariç</p>
    </header>
    {!rows.length ? <section className="rounded-xl border border-dashed bg-card p-5">
      <h2 className="font-semibold">Karşılaştırılacak alış kaydı yok</h2>
      <p className="mt-1 text-sm text-muted-foreground">Bu satış birimi için KDV ayrıştırılmış bir alış faturası gerekir.</p>
      <Link href="/purchases" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">Alış faturalarını aç</Link>
    </section> : <div role="region" aria-label="Tedarikçi fiyat karşılaştırması" tabIndex={0} className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full table-fixed text-left text-sm [overflow-wrap:anywhere] [&_td]:px-2 [&_th]:px-2 [&_th]:py-3 sm:table-auto sm:[&_td]:px-3 sm:[&_th]:px-3">
        <thead className="bg-muted"><tr><th scope="col">Tedarikçi</th><th scope="col">Fatura</th><th scope="col">Kayıt tarihi</th><th scope="col" className="text-right">Net maliyet / {product.unit}</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.supplierId} className="border-t">
          <td className="py-2"><Link className="underline" href={`/suppliers/${row.supplierId}`}>{row.supplierName}</Link></td>
          <td>{row.invoiceNumber ?? "—"}</td>
          <td>{row.recordedAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</td>
          <td className="text-right tabular-nums">{row.netUnitCost.replace(".", ",")} TL</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </main>;
}
