import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Barcode,
  Boxes,
  CheckCircle2,
  Clock3,
  Package,
  PackagePlus,
  Pencil,
  TrendingUp,
  Wallet,
  History,
  ShoppingBag,
  Tags,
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
    where: {
      id,
      storeId: user.storeId,
    },
    include: {
      category: {
        select: { name: true },
      },
      inventory: {
        select: { quantity: true },
      },
      barcodes: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { barcode: true },
      },
    },
  });

  if (!product) {
    notFound();
  }

  const movements = await prisma.stockMovement.findMany({
    where: {
      productId: product.id,
      storeId: user.storeId,
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 10,
    include: {
      user: {
        select: { name: true },
      },
    },
  });

  const stock = Number(product.inventory?.quantity ?? 0);
  const minimum = Number(product.minStock);
  const purchase = Number(product.purchasePrice);
  const sale = Number(product.salePrice);
  const vat = Number(product.vatRate);

  const netSale = product.salePrice.div(product.vatRate.div(100).plus(1));
  const netProfit = netSale.minus(product.purchasePrice);
  const profit = netProfit.toNumber();
  const margin = netSale.gt(0) ? netProfit.div(netSale).mul(100).toNumber() : 0;
  const markup = product.purchasePrice.gt(0) ? netProfit.div(product.purchasePrice).mul(100).toNumber() : 0;

  const stockCost = stock * purchase;
  const potentialRevenue = stock * sale;
  const potentialProfit = netProfit.mul(product.inventory?.quantity ?? 0).toNumber();

  const isEmpty = stock <= 0;
  const isLow = !isEmpty && minimum > 0 && stock <= minimum;
  const isCritical = isEmpty || isLow;

  const replenishment = Math.max(0, minimum - stock);

  const stockProgress =
    minimum > 0
      ? Math.min(100, (stock / minimum) * 100)
      : stock > 0
        ? 100
        : 0;

  const created = Array.isArray(query.created)
    ? query.created[0]
    : query.created;

  const dateFormat = (date: Date) =>
    new Intl.DateTimeFormat("tr-TR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "Europe/Istanbul",
    }).format(date);

  return (
    <main className="[&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-emerald-700 min-h-screen bg-[#f7f8fa] text-[#202923]">
      {/* HEADER */}
      <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-4 border-b border-gray-200 bg-white px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-3">
          <Link
            href="/products"
            aria-label="Ürün listesine dön"
            className="rounded-lg border border-gray-200 p-2 text-gray-600 transition hover:bg-gray-50"
          >
            <ArrowLeft size={19} />
          </Link>

          <div>
            <h1 className="text-lg font-bold">Ürün profili</h1>
            <p className="text-xs text-gray-600">
              Ürün bilgileri ve performans özeti
            </p>
          </div>
        </div>

        <LogoutButton />
      </header>

      <div className="mx-auto max-w-7xl space-y-4 p-3 sm:p-5">
        {/* CREATED MESSAGE */}
        {created === "1" && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            <CheckCircle2 size={20} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">Ürün başarıyla oluşturuldu.</p>
              <p className="mt-1">
                Ürününe stok ekleyerek kullanmaya başlayabilirsin.
              </p>
            </div>
          </div>
        )}

        {/* PRODUCT HEADER */}
        <section className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
          <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
            <div className="flex min-w-0 items-start gap-4">
              <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 sm:size-16">
                <Package size={30} />
              </span>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="break-words text-2xl font-bold sm:text-3xl">
                    {product.name}
                  </h2>

                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      product.active
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-gray-100 text-gray-600"
                    }`}
                  >
                    {product.active ? "Aktif ürün" : "Pasif ürün"}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-gray-600">
                  <span className="inline-flex items-center gap-1.5">
                    <Tags size={15} />
                    {product.category?.name ?? "Kategorisiz"}
                  </span>

                  <span className="inline-flex items-center gap-1.5">
                    <Boxes size={15} />
                    {unitLabels[product.unit] ?? product.unit}
                  </span>

                  <span className="inline-flex items-center gap-1.5">
                    <Barcode size={15} />
                    {product.barcodes.length} barkod
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Link
                href={`/products/${product.id}/stock`}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800"
              >
                <PackagePlus size={17} />
                Stok yönetimi
              </Link>
              <Link href={`/products/${product.id}/packages`} className="inline-flex items-center rounded-lg border px-4 py-2.5 text-sm font-semibold">Koli / paket</Link>
              <Link href={`/products/${product.id}/supplier-prices`} className="inline-flex items-center rounded-lg border px-4 py-2.5 text-sm font-semibold">Tedarikçi fiyatları</Link>

              <Link
                href={`/products/${product.id}/edit`}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
              >
                <Pencil size={17} />
                Ürünü düzenle
              </Link>
            </div>
          </div>
        </section>

        {/* STOCK STATUS */}
        <nav aria-label="Ürün profili bölümleri" className="flex flex-wrap gap-1 rounded-lg border border-gray-200 bg-white p-1 text-sm font-semibold text-emerald-800 [&_a]:rounded-lg [&_a]:px-3 [&_a]:py-2 [&_a:hover]:bg-emerald-50">
          <a href="#stok">Stok</a>
          <a href="#fiyat">Fiyat ve kârlılık</a>
          <a href="#barkod">Barkodlar</a>
          <a href="#hareketler">Stok hareketleri</a>
        </nav>

        <section id="stok" className="scroll-mt-20">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold">Stok durumu</h3>
              <p className="mt-1 text-sm text-gray-600">
                Ürünün mevcut stok seviyesi ve ihtiyaç bilgisi.
              </p>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                isEmpty
                  ? "bg-red-100 text-red-700"
                  : isLow
                    ? "bg-amber-100 text-amber-800"
                    : "bg-emerald-100 text-emerald-800"
              }`}
            >
              {isCritical ? (
                <AlertTriangle size={14} />
              ) : (
                <CheckCircle2 size={14} />
              )}

              {isEmpty
                ? "Stok tükendi"
                : isLow
                  ? "Kritik stok"
                  : "Stok yeterli"}
            </span>
          </div>

          <div className="grid gap-2 min-[440px]:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-600">
                  Mevcut stok
                </p>
                <span className="rounded-lg bg-blue-50 p-2 text-blue-700">
                  <Boxes size={20} />
                </span>
              </div>

              <p className="mt-1 text-xl font-bold tabular-nums">
                {formatQty(stock, product.unit)}
              </p>

              <p className="mt-2 text-xs text-gray-600">
                Sistemdeki güncel miktar
              </p>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-600">
                  Minimum stok
                </p>
                <span className="rounded-lg bg-amber-50 p-2 text-amber-700">
                  <AlertTriangle size={20} />
                </span>
              </div>

              <p className="mt-1 text-xl font-bold tabular-nums">
                {formatQty(minimum, product.unit)}
              </p>

              <p className="mt-2 text-xs text-gray-600">
                {minimum > 0
                  ? isCritical
                    ? `Tamamlama ihtiyacı: ${formatQty(replenishment, product.unit)}`
                    : "Minimum seviyenin üzerinde"
                  : "Minimum stok seviyesi belirlenmemiş"}
              </p>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-600">
                  Stok maliyeti
                </p>
                <span className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
                  <Wallet size={20} />
                </span>
              </div>

              <p className="mt-1 text-xl font-bold tabular-nums">
                {formatMoney(stockCost)}
              </p>

              <p className="mt-2 text-xs text-gray-600">
                Mevcut alış fiyatı üzerinden
              </p>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-600">
                  Potansiyel satış değeri
                </p>
                <span className="rounded-lg bg-purple-50 p-2 text-purple-700">
                  <ShoppingBag size={20} />
                </span>
              </div>

              <p className="mt-1 text-xl font-bold tabular-nums">
                {formatMoney(potentialRevenue)}
              </p>

              <p className="mt-2 text-xs text-gray-600">
                Mevcut stok × satış fiyatı
              </p>
            </div>
          </div>
        </section>

        {/* STOCK PROGRESS */}
        <section className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold">Stok seviyesi göstergesi</h3>
              <p className="mt-1 text-xs text-gray-600">
                Mevcut stok ile minimum stok seviyesinin karşılaştırması.
              </p>
            </div>

            <span className="text-sm font-semibold tabular-nums">
              {minimum > 0
                ? `%${Math.round(stockProgress)}`
                : "Minimum belirlenmedi"}
            </span>
          </div>

          <div className="mt-5 h-3 overflow-hidden rounded-full bg-gray-100">
            <div
              className={`h-full rounded-full transition-all ${
                isEmpty
                  ? "bg-red-500"
                  : isLow
                    ? "bg-amber-500"
                    : "bg-emerald-500"
              }`}
              style={{ width: `${stockProgress}%` }}
            />
          </div>

          <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-gray-600">
            <span>Mevcut: {formatQty(stock, product.unit)}</span>
            <span>Minimum: {formatQty(minimum, product.unit)}</span>
          </div>
        </section>

        {/* FINANCIAL SUMMARY */}
        <section id="fiyat" className="scroll-mt-20">
          <div className="mb-4">
            <h3 className="text-lg font-bold">Fiyat ve kârlılık</h3>
            <p className="mt-1 text-sm text-gray-600">
              Ürünün alış, satış ve tahmini kâr bilgileri.
            </p>
          </div>

          <div className="grid gap-2 min-[440px]:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
              <p className="text-sm text-gray-600">Alış fiyatı</p>
              <p className="mt-3 text-2xl font-bold tabular-nums">
                {formatMoney(purchase)}
              </p>
              <p className="mt-2 text-xs text-gray-600">
                Ürün başına maliyet
              </p>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
              <p className="text-sm text-gray-600">Satış fiyatı</p>
              <p className="mt-3 text-2xl font-bold tabular-nums">
                {formatMoney(sale)}
              </p>
              <p className="mt-2 text-xs text-gray-600">
                KDV oranı: %{vat}
              </p>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
              <p className="text-sm text-gray-600">Birim kâr</p>
              <p
                className={`mt-3 text-2xl font-bold tabular-nums ${
                  profit < 0 ? "text-red-700" : "text-emerald-700"
                }`}
              >
                {formatMoney(profit)}
              </p>
              <p className="mt-2 text-xs text-gray-600">
                KDV hariç satış fiyatı − alış maliyeti
              </p>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
              <p className="text-sm text-gray-600">Kâr marjı</p>
              <p
                className={`mt-3 text-2xl font-bold tabular-nums ${
                  margin < 0 ? "text-red-700" : "text-emerald-700"
                }`}
              >
                %{margin.toLocaleString("tr-TR", {
                  maximumFractionDigits: 2,
                })}
              </p>
              <p className="mt-2 text-xs text-gray-600">
                Alış fiyatına göre kâr artışı: %{markup.toLocaleString("tr-TR", {
                  maximumFractionDigits: 2,
                })}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
            <div className="flex items-center gap-3">
              <span className="rounded-lg bg-emerald-50 p-2.5 text-emerald-700">
                <TrendingUp size={21} />
              </span>

              <div>
                <h4 className="font-semibold">Tahmini stok kârı</h4>
                <p className="mt-1 text-xs text-gray-600">
                  Mevcut stokun tamamı mevcut satış fiyatından satılırsa
                  oluşabilecek KDV hariç brüt kâr.
                </p>
              </div>
            </div>

            <p
              className={`mt-1 text-xl font-bold tabular-nums ${
                potentialProfit < 0 ? "text-red-700" : "text-emerald-700"
              }`}
            >
              {formatMoney(potentialProfit)}
            </p>

            <p className="mt-2 text-xs leading-5 text-gray-600">
              Bu tutar tahminidir ve mevcut alış maliyetine dayanır. Satış KDV’si
              hariç tutulmuştur; işletme giderleri, indirimler ve diğer maliyetler
              hesaba katılmamıştır.
            </p>
          </div>
        </section>

        {/* BARCODES */}
        <section id="barkod" className="scroll-mt-20 rounded-lg border border-gray-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="rounded-lg bg-gray-100 p-2.5 text-gray-700">
                <Barcode size={21} />
              </span>

              <div>
                <h3 className="font-semibold">Ürün barkodları</h3>
                <p className="mt-1 text-xs text-gray-600">
                  Bu ürüne tanımlanmış barkod numaraları.
                </p>
              </div>
            </div>

            <span className="rounded-full bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-600">
              {product.barcodes.length} barkod
            </span>
          </div>

          {product.barcodes.length === 0 ? (
            <div className="mt-5 rounded-lg border border-dashed border-gray-200 p-6 text-center">
              <Barcode size={27} className="mx-auto text-gray-300" />
              <p className="mt-2 text-sm font-medium text-gray-600">
                Henüz barkod tanımlanmamış.
              </p>
              <p className="mt-1 text-xs text-gray-600">
                Ürünü düzenleyerek barkod ekleyebilirsin.
              </p>
            </div>
          ) : (
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {product.barcodes.map((item, index) => (
                <div
                  key={item.barcode}
                  className="flex items-center gap-3 rounded-lg border border-gray-100 bg-gray-50 p-4"
                >
                  <span className="rounded-lg bg-white p-2 text-gray-600">
                    <Barcode size={19} />
                  </span>

                  <div className="min-w-0">
                    <p className="font-mono text-sm font-semibold text-gray-800">
                      {item.barcode}
                    </p>
                    <p className="mt-1 text-xs text-gray-600">
                      {index === 0 ? "Birincil barkod" : `Ek barkod ${index}`}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* RECENT MOVEMENTS */}
        <section id="hareketler" className="scroll-mt-20 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-3 sm:p-4">
            <div className="flex items-center gap-3">
              <span className="rounded-lg bg-gray-100 p-2.5 text-gray-700">
                <History size={21} />
              </span>

              <div>
                <h3 className="font-semibold">Son stok hareketleri</h3>
                <p className="mt-1 text-xs text-gray-600">
                  Ürüne ait en son 10 stok işlemi.
                </p>
              </div>
            </div>

            <Link
              href={`/products/${product.id}/stock`}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
            >
              <Clock3 size={15} />
              Tüm stok geçmişi
            </Link>
          </div>

          {movements.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <History size={32} className="mx-auto text-gray-300" />
              <p className="mt-3 font-semibold text-gray-700">
                Henüz stok hareketi yok.
              </p>
              <p className="mt-1 text-sm text-gray-600">
                Stok işlemleri burada görüntülenecek.
              </p>
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Tarih</th>
                      <th className="px-3 py-2 font-semibold">İşlem</th>
                      <th className="px-3 py-2 text-right font-semibold">
                        Değişim
                      </th>
                      <th className="px-3 py-2 text-right font-semibold">
                        Önce → Sonra
                      </th>
                      <th className="px-3 py-2 font-semibold">Açıklama</th>
                      <th className="px-3 py-2 font-semibold">Kullanıcı</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-100">
                    {movements.map((movement) => {
                      const change = Number(movement.quantityChange);
                      const positive = change > 0;
                      const negative = change < 0;

                      return (
                        <tr
                          key={movement.id}
                          className="transition hover:bg-gray-50"
                        >
                          <td className="whitespace-nowrap px-3 py-2 text-gray-600">
                            {dateFormat(movement.createdAt)}
                          </td>

                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${
                                positive
                                  ? "bg-emerald-50 text-emerald-700"
                                  : negative
                                    ? "bg-red-50 text-red-700"
                                    : "bg-gray-100 text-gray-700"
                              }`}
                            >
                              {movementTypeLabels[movement.type] ??
                                movement.type}
                            </span>
                          </td>

                          <td
                            className={`whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${
                              positive
                                ? "text-emerald-700"
                                : negative
                                  ? "text-red-700"
                                  : "text-gray-700"
                            }`}
                          >
                            {positive ? "+" : ""}
                            {formatQty(change, product.unit)}
                          </td>

                          <td className="whitespace-nowrap px-3 py-2 text-right text-gray-600 tabular-nums">
                            {movement.stockBefore !== null &&
                            movement.stockAfter !== null
                              ? `${formatQty(movement.stockBefore, product.unit)} → ${formatQty(movement.stockAfter, product.unit)}`
                              : "—"}
                          </td>

                          <td className="max-w-xs px-3 py-2 text-gray-600">
                            {movement.reason && (
                              <span className="font-medium">
                                {reasonLabels[movement.reason]}
                              </span>
                            )}

                            {movement.reason && movement.note ? " · " : ""}

                            {movement.note ??
                              (!movement.reason ? "—" : "")}
                          </td>

                          <td className="whitespace-nowrap px-3 py-2 text-gray-600">
                            {movement.user?.name ?? "Sistem"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* MOBILE MOVEMENTS */}
              <div className="divide-y divide-gray-100 md:hidden">
                {movements.map((movement) => {
                  const change = Number(movement.quantityChange);
                  const positive = change > 0;
                  const negative = change < 0;

                  return (
                    <div key={movement.id} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold">
                            {movementTypeLabels[movement.type] ??
                              movement.type}
                          </p>
                          <p className="mt-1 text-xs text-gray-600">
                            {dateFormat(movement.createdAt)}
                          </p>
                        </div>

                        <span
                          className={`whitespace-nowrap text-sm font-bold tabular-nums ${
                            positive
                              ? "text-emerald-700"
                              : negative
                                ? "text-red-700"
                                : "text-gray-700"
                          }`}
                        >
                          {positive ? "+" : ""}
                          {formatQty(change, product.unit)}
                        </span>
                      </div>

                      <div className="rounded-lg bg-gray-50 p-3">
                        <p className="text-xs text-gray-600">
                          Önceki → Sonraki stok
                        </p>
                        <p className="mt-1 text-sm font-semibold tabular-nums">
                          {movement.stockBefore !== null &&
                          movement.stockAfter !== null
                            ? `${formatQty(movement.stockBefore, product.unit)} → ${formatQty(movement.stockAfter, product.unit)}`
                            : "—"}
                        </p>
                      </div>

                      <div className="flex flex-wrap justify-between gap-2 text-xs text-gray-600">
                        <span>
                          {movement.reason
                            ? reasonLabels[movement.reason]
                            : "Neden belirtilmemiş"}
                        </span>
                        <span>{movement.user?.name ?? "Sistem"}</span>
                      </div>

                      {movement.note && (
                        <p className="rounded-lg border border-gray-100 p-3 text-xs leading-5 text-gray-600">
                          {movement.note}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* FOOTER INFORMATION */}
        <div className="rounded-lg border border-gray-200 bg-white p-4 text-xs leading-6 text-gray-600">
          <p>
            <strong className="text-gray-700">Bilgilendirme:</strong>{" "}
            Stok maliyeti mevcut alış fiyatına göre tahmin edilir. Potansiyel
            satış değeri ve stok kârı, mevcut fiyatların değişmediği varsayımıyla
            hesaplanır; kesin muhasebe veya net kâr değeri değildir.
          </p>
        </div>
      </div>
    </main>
  );
}
