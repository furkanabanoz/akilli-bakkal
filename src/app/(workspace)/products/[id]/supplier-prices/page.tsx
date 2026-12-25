import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { getSupplierPrices } from "@/lib/supplier-prices";

export default async function SupplierPricesPage({ params }: { params: Promise<{ id: string }> }) {
  const { storeId } = await requireRole(["OWNER", "MANAGER"]);
  const { id } = await params;
  const product = await prisma.product.findFirst({ where: { id, storeId }, select: { name: true, unit: true } });
  if (!product) notFound();
  const now = new Date();
  const rows = await getSupplierPrices(
    storeId, [id], new Date(+now - 90 * 86_400_000), now
  );
  const valid = rows.filter(row => {
    const cost = new Prisma.Decimal(row.netUnitCost);
    return cost.isFinite() && cost.gt(0);
  });
  const cheapest = valid[0] ?? null;
  const format = (value: string | null) =>
    value === null ? "—" : value.replace(".", ",");
  const saving = (value: string) => {
    const cost = new Prisma.Decimal(value);
    if (!cheapest || !cost.isFinite() || !cost.gt(0)) return null;
    return cost.minus(cheapest.netUnitCost).toFixed(6);
  };
  return <main className="mx-auto max-w-4xl space-y-4 p-4">
    <Link href={`/products/${encodeURIComponent(id)}`} className="underline">Ürüne dön</Link>
    <header className="space-y-1">
      <h1 className="text-xl font-semibold">Tedarikçi fiyatları</h1>
      <p className="break-words text-sm text-muted-foreground">{product.name} · Aktif tedarikçiler · Son 90 gün · KDV hariç</p>
      <p className="text-xs text-muted-foreground">
        Geçmiş alış fiyatları güncel teklif değildir. Nakliye, iskonto koşulları ve teslimat ayrıca doğrulanmalıdır.
      </p>
      {cheapest && <p className="rounded-lg border bg-muted p-3 text-sm">
        En düşük pozitif kayıtlı birim maliyet: {cheapest.supplierName}
        {" · "}{format(cheapest.netUnitCost)} TL
      </p>}
    </header>
    {!rows.length ? <section className="rounded-xl border border-dashed bg-card p-5">
      <h2 className="font-semibold">Karşılaştırılacak alış kaydı yok</h2>
      <p className="mt-1 text-sm text-muted-foreground">Bu satış birimi için KDV ayrıştırılmış bir alış faturası gerekir.</p>
      <Link href="/purchases" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">Alış faturalarını aç</Link>
    </section> : <div role="region" aria-label="Tedarikçi fiyat karşılaştırması" tabIndex={0} className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[760px] table-auto text-left text-sm [overflow-wrap:anywhere] [&_td]:px-2 [&_th]:px-2 [&_th]:py-3 sm:table-auto sm:[&_td]:px-3 sm:[&_th]:px-3">
        <thead className="bg-muted"><tr><th scope="col">Tedarikçi</th><th scope="col">Fatura</th><th scope="col">Kayıt tarihi</th><th scope="col" className="text-right">Net maliyet / {product.unit}</th>
          <th scope="col">Önceki maliyet</th>
          <th scope="col">Değişim</th>
          <th scope="col">Birim fiyat farkı</th>
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.supplierId} className="border-t">
          <td className="py-2"><Link className="underline" href={`/suppliers/${row.supplierId}`}>{row.supplierName}</Link></td>
          <td>{row.invoiceNumber ?? "—"}</td>
          <td>{row.recordedAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</td>
          <td className="text-right tabular-nums">
            {format(row.netUnitCost)} TL
            {row.supplierId === cheapest?.supplierId && <span className="block text-xs">En düşük pozitif fiyat</span>}
          </td>
          <td className="tabular-nums">{format(row.previousNetUnitCost)}</td>
          <td className="tabular-nums">
            {format(row.costChangeAmount)}
            {row.costChangePercent !== null && <span className="block">%{format(row.costChangePercent)}</span>}
          </td>
          <td className="tabular-nums">
            {saving(row.netUnitCost) === null
              ? "Karşılaştırılamaz"
              : `${format(saving(row.netUnitCost))} TL`}
          </td>
        </tr>)}</tbody>
      </table>
    </div>}
  </main>;
}
