import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";

export default async function SupplierPricesPage({ params }: { params: Promise<{ id: string }> }) {
  const { storeId } = await requireRole(["OWNER", "MANAGER"]);
  const { id } = await params;
  const product = await prisma.product.findFirst({ where: { id, storeId }, select: { name: true, unit: true } });
  if (!product) notFound();
  // Select the latest comparable, tax-separated invoice line for each supplier independently.
  const rows = await prisma.$queryRaw<{
    supplierId: string; supplierName: string; invoiceNumber: string | null;
    recordedAt: Date; netUnitCost: string;
  }[]>`
    SELECT DISTINCT ON (supplier.id) supplier.id AS "supplierId", supplier.name AS "supplierName",
      purchase."invoiceNumber", purchase."createdAt" AS "recordedAt",
      round(item."netAmount" / item.quantity, 6)::text AS "netUnitCost"
    FROM "PurchaseItem" item
    JOIN "Purchase" purchase ON purchase.id = item."purchaseId"
    JOIN "Supplier" supplier ON supplier.id = purchase."supplierId" AND supplier."storeId" = ${storeId}
    WHERE item."productId" = ${id} AND purchase."storeId" = ${storeId}
      AND item.unit::text = ${product.unit} AND item."netAmount" IS NOT NULL AND item.quantity > 0
    ORDER BY supplier.id, purchase."createdAt" DESC, item.id DESC
  `;
  return <main className="mx-auto max-w-4xl space-y-4 p-4">
    <Link href={`/products/${encodeURIComponent(id)}`} className="underline">Ürüne dön</Link>
    <header className="space-y-1">
      <h1 className="text-xl font-semibold">Tedarikçi fiyatları</h1>
      <p className="break-words text-sm text-muted-foreground">{product.name} · Son alış faturaları, KDV hariç</p>
    </header>
    {!rows.length ? <p className="rounded-lg border bg-card p-5 text-sm text-muted-foreground">Bu birimde KDV ayrıştırılmış alış kaydı yok.</p> : <div className="overflow-auto rounded-lg border bg-card">
      <table className="w-full text-left text-sm">
        <thead><tr><th scope="col">Tedarikçi</th><th scope="col">Fatura</th><th scope="col">Kayıt tarihi</th><th scope="col" className="text-right">Net maliyet / {product.unit}</th></tr></thead>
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
