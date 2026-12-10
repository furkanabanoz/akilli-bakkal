import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Barcode,
  Boxes,
  PackageMinus,
  PackagePlus,
  Pencil,
} from "lucide-react";

import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import LogoutButton from "@/components/logout-button";
import {
  formatMoney,
  formatQty,
  movementTypeLabels,
  unitLabels,
} from "@/lib/product-labels";
import { reasonLabels } from "@/lib/stock";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string | string[] }>;
};

export default async function ProductProfilePage({
  params,
  searchParams,
}: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/products");
  const [{ id }, query] = await Promise.all([params, searchParams]);

  const product = await prisma.product.findFirst({
    where: { id, storeId: user.storeId },
    include: {
      category: { select: { name: true } },
      inventory: { select: { quantity: true } },
      barcodes: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { barcode: true },
      },
    },
  });

  if (!product) notFound();

  const movements = await prisma.stockMovement.findMany({
    where: { productId: product.id, storeId: user.storeId },
    orderBy: { createdAt: "desc" },
    take: 10,
    include: { user: { select: { name: true } } },
  });

  const stock = Number(product.inventory?.quantity ?? 0);
  const minimum = Number(product.minStock);
  const isEmpty = stock <= 0;
  const isLow = !isEmpty && minimum > 0 && stock <= minimum;

  const purchase = Number(product.purchasePrice);
  const sale = Number(product.salePrice);
  const profit = sale - purchase;
  const margin = sale > 0 ? (profit / sale) * 100 : 0;

  const created = Array.isArray(query.created)
    ? query.created[0]
    : query.created;

  return (
    <main className="min-h-screen bg-[#f7f8fa] text-[#202923]">
      <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-4 border-b border-gray-200 bg-white px-4 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <Link
            href="/products"
            aria-label="Ürün listesine dön"
            className="rounded-xl border border-gray-200 p-2 text-gray-600 transition hover:bg-gray-50"
          >
            <ArrowLeft size={19} />
          </Link>
          <div>
            <h1 className="text-lg font-bold">Ürün profili</h1>
            <p className="text-xs text-gray-500">
              Bilgiler, stok durumu ve son hareketler
            </p>
          </div>
        </div>
        <LogoutButton />
      </header>

      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
        {created === "1" && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            Ürün oluşturuldu. Aşağıdan hemen stok ekleyebilirsin.
          </div>
        )}

        <section className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
          <div className="flex items-center gap-4">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
              <Boxes size={28} />
            </span>
            <div>
              <h2 className="text-2xl font-bold">{product.name}</h2>
              <p className="mt-1 text-sm text-gray-500">
                {product.category?.name ?? "Kategorisiz"} ·{" "}
                {unitLabels[product.unit]} ·{" "}
                <span
                  className={
                    product.active ? "text-emerald-700" : "text-gray-500"
                  }
                >
                  {product.active ? "Aktif" : "Pasif"}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href={`/products/${product.id}/stock`}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800"
            >
              <PackagePlus size={17} />
              Stok ekle / çıkar
            </Link>
            <Link
              href={`/products/${product.id}/edit`}
              className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
            >
              <Pencil size={17} />
              Düzenle
            </Link>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div
            className={`rounded-2xl border p-5 ${
              isEmpty
                ? "border-red-200 bg-red-50"
                : isLow
                  ? "border-orange-200 bg-orange-50"
                  : "border-gray-200 bg-white"
            }`}
          >
            <p className="text-sm text-gray-500">Mevcut stok</p>
            <p className="mt-2 text-3xl font-bold tabular-nums">
              {formatQty(stock, product.unit)}
            </p>
            <p
              className={`mt-1 flex items-center gap-1 text-xs font-medium ${
                isEmpty
                  ? "text-red-700"
                  : isLow
                    ? "text-orange-700"
                    : "text-emerald-700"
              }`}
            >
              {(isEmpty || isLow) && <AlertTriangle size={13} />}
              {isEmpty ? "Tükendi" : isLow ? "Azalıyor" : "Yeterli"}
            </p>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5">
            <p className="text-sm text-gray-500">Minimum stok</p>
            <p className="mt-2 text-3xl font-bold tabular-nums">
              {formatQty(minimum, product.unit)}
            </p>
            <p className="mt-1 text-xs text-gray-400">Uyarı seviyesi</p>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5">
            <p className="text-sm text-gray-500">Satış fiyatı</p>
            <p className="mt-2 text-3xl font-bold tabular-nums">
              {formatMoney(sale)}
            </p>
            <p className="mt-1 text-xs text-gray-400">
              Alış: {formatMoney(purchase)} · KDV %{Number(product.vatRate)}
            </p>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5">
            <p className="text-sm text-gray-500">Birim kâr</p>
            <p
              className={`mt-2 text-3xl font-bold tabular-nums ${
                profit < 0 ? "text-red-700" : ""
              }`}
            >
              {formatMoney(profit)}
            </p>
            <p className="mt-1 text-xs text-gray-400">
              Marj: %{margin.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}
            </p>
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
          <h3 className="flex items-center gap-2 font-semibold">
            <Barcode size={18} />
            Barkodlar
          </h3>
          {product.barcodes.length === 0 ? (
            <p className="mt-3 text-sm text-gray-500">
              Bu ürüne barkod tanımlanmamış.
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {product.barcodes.map((item) => (
                <span
                  key={item.barcode}
                  className="rounded-lg bg-gray-100 px-3 py-1.5 font-mono text-sm text-gray-700"
                >
                  {item.barcode}
                </span>
              ))}
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 p-5 sm:px-7">
            <h3 className="font-semibold">Son stok hareketleri</h3>
            <p className="mt-1 text-sm text-gray-500">
              En son {movements.length} hareket gösteriliyor.
            </p>
          </div>

          {movements.length === 0 ? (
            <p className="px-7 py-10 text-center text-sm text-gray-500">
              Henüz stok hareketi yok.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-5 py-3">Tarih</th>
                    <th className="px-5 py-3">Tür</th>
                    <th className="px-5 py-3 text-right">Değişim</th>
                    <th className="px-5 py-3 text-right">Önce → Sonra</th>
                    <th className="px-5 py-3">Neden / Not</th>
                    <th className="px-5 py-3">Kullanıcı</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {movements.map((m) => {
                    const change = Number(m.quantityChange);
                    return (
                      <tr key={m.id}>
                        <td className="whitespace-nowrap px-5 py-3 text-gray-600">
                          {m.createdAt.toLocaleString("tr-TR", {
                            dateStyle: "short",
                            timeStyle: "short",
                            timeZone: "Europe/Istanbul",
                          })}
                        </td>
                        <td className="px-5 py-3">
                          <span
                            className={`rounded-lg px-2 py-1 text-xs font-semibold ${
                              m.type === "SALE"
                                ? "bg-blue-100 text-blue-700"
                                : change < 0
                                  ? "bg-red-100 text-red-700"
                                  : "bg-emerald-100 text-emerald-700"
                            }`}
                          >
                            {movementTypeLabels[m.type] ?? m.type}
                          </span>
                        </td>
                        <td
                          className={`px-5 py-3 text-right font-semibold tabular-nums ${
                            change < 0 ? "text-red-700" : "text-emerald-700"
                          }`}
                        >
                          {change > 0 ? "+" : ""}
                          {formatQty(change)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums text-gray-600">
                          {m.stockBefore !== null && m.stockAfter !== null
                            ? `${formatQty(m.stockBefore)} → ${formatQty(m.stockAfter)}`
                            : "—"}
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {m.reason && (
                            <span className="font-medium">
                              {reasonLabels[m.reason]}
                            </span>
                          )}
                          {m.reason && m.note ? " · " : ""}
                          {m.note ?? (m.reason ? "" : "—")}
                        </td>
                        <td className="px-5 py-3 text-gray-600">
                          {m.user?.name ?? "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}