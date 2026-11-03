
"use client";

import {
  Banknote,
  ShoppingCart,
  TrendingUp,
  Wallet,
  Package,
  Boxes,
  CircleAlert,
} from "lucide-react";

type ReportSale = {
  id: string;
  createdAt: string;
  total: number;
  paymentMethod: "CASH" | "CARD";
  cashier: string;
  items: {
    productName: string;
    quantity: number;
    lineTotal: number;
    unitCost: number | null;
  }[];
};

type ReportInventory = {
  productName: string;
  quantity: number;
  purchasePrice: number;
  minStock: number;
};

type ReportDashboardProps = {
  sales: ReportSale[];
  inventory: ReportInventory[];
};

const currency = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
});

const quantityFormat = new Intl.NumberFormat("tr-TR", {
  maximumFractionDigits: 3,
});

const dateFormat = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short",
  timeStyle: "short",
});

export default function ReportDashboard({
  sales,
  inventory,
}: ReportDashboardProps) {
  // SATIŞ HESAPLAMALARI

  const revenue = sales.reduce(
    (sum, sale) => sum + sale.total,
    0
  );

  const cashSales = sales.filter(
    (sale) => sale.paymentMethod === "CASH"
  );

  const cardSales = sales.filter(
    (sale) => sale.paymentMethod === "CARD"
  );

  const cashTotal = cashSales.reduce(
    (sum, sale) => sum + sale.total,
    0
  );

  const cardTotal = cardSales.reduce(
    (sum, sale) => sum + sale.total,
    0
  );

  const allItems = sales.flatMap(
    (sale) => sale.items
  );

  const knownCostItems = allItems.filter(
    (item) => item.unitCost !== null
  );

  const grossProfit = knownCostItems.reduce(
    (sum, item) =>
      sum +
      item.lineTotal -
      item.unitCost! * item.quantity,
    0
  );

  const totalItemCount = allItems.length;
  const knownCostCount = knownCostItems.length;

  // STOK HESAPLAMALARI

  const totalStock = inventory.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  const stockValue = inventory.reduce(
    (sum, item) =>
      sum + item.quantity * item.purchasePrice,
    0
  );

  const lowStock = inventory.filter(
    (item) => item.quantity <= item.minStock
  );

  const stats = [
    {
      label: "Toplam satış",
      value: String(sales.length),
      description: "Gerçekleşen işlem sayısı",
      icon: ShoppingCart,
    },
    {
      label: "Toplam ciro",
      value: currency.format(revenue),
      description: "Tüm satışların toplamı",
      icon: Banknote,
    },
    {
      label: "Brüt kâr",
      value:
        knownCostCount === totalItemCount
          ? currency.format(grossProfit)
          : "Eksik maliyet verisi",
      description:
        totalItemCount === 0
          ? "Henüz satış kalemi yok"
          : `${knownCostCount}/${totalItemCount} kalemin maliyeti kayıtlı`,
      icon: TrendingUp,
    },
    {
      label: "Toplam stok",
      value: quantityFormat.format(totalStock),
      description: `${inventory.length} aktif ürün`,
      icon: Boxes,
    },
    {
      label: "Stok maliyeti",
      value: currency.format(stockValue),
      description: "Mevcut stokların alış maliyeti",
      icon: Package,
    },
    {
      label: "Kritik stok",
      value: `${lowStock.length} ürün`,
      description: "Minimum stok seviyesinde veya altında",
      icon: CircleAlert,
    },
  ];

  return (
    <div className="space-y-6">

      {/* İSTATİSTİK KARTLARI */}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {stats.map((stat) => {
          const Icon = stat.icon;

          return (
            <article
              key={stat.label}
              className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:shadow-md"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-500">
                  {stat.label}
                </p>

                <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
                  <Icon size={20} />
                </span>
              </div>

              <p className="mt-4 break-words text-2xl font-bold">
                {stat.value}
              </p>

              <p className="mt-2 text-xs text-gray-500">
                {stat.description}
              </p>
            </article>
          );
        })}
      </section>

      {/* ÖDEME YÖNTEMLERİ */}

      <section className="grid gap-4 sm:grid-cols-2">

        <article className="rounded-2xl border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-emerald-50 p-3 text-emerald-700">
              <Wallet size={21} />
            </span>

            <div>
              <p className="text-sm text-gray-500">
                Nakit satışları
              </p>

              <p className="mt-1 text-xl font-bold">
                {currency.format(cashTotal)}
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm text-gray-500">
            {cashSales.length} işlem
          </p>
        </article>

        <article className="rounded-2xl border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-blue-50 p-3 text-blue-700">
              <Banknote size={21} />
            </span>

            <div>
              <p className="text-sm text-gray-500">
                Kart satışları
              </p>

              <p className="mt-1 text-xl font-bold">
                {currency.format(cardTotal)}
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm text-gray-500">
            {cardSales.length} işlem
          </p>
        </article>

      </section>

      {/* KRİTİK STOKLAR */}

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">

        <div className="border-b border-gray-100 p-5">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-amber-50 p-2.5 text-amber-700">
              <CircleAlert size={21} />
            </span>

            <div>
              <h2 className="font-semibold">
                Kritik stok raporu
              </h2>

              <p className="mt-1 text-sm text-gray-500">
                Minimum stok seviyesine ulaşan ürünler
              </p>
            </div>
          </div>
        </div>

        {lowStock.length === 0 ? (
          <p className="p-8 text-center text-sm text-emerald-700">
            Kritik stok bulunmuyor.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-5 py-3 font-medium">
                    Ürün
                  </th>
                  <th className="px-5 py-3 font-medium">
                    Mevcut stok
                  </th>
                  <th className="px-5 py-3 font-medium">
                    Minimum stok
                  </th>
                  <th className="px-5 py-3 text-right font-medium">
                    Alış maliyeti
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {lowStock.map((item) => (
                  <tr key={item.productName}>
                    <td className="px-5 py-4 font-medium">
                      {item.productName}
                    </td>
                    <td className="px-5 py-4 text-amber-700">
                      {quantityFormat.format(item.quantity)}
                    </td>
                    <td className="px-5 py-4">
                      {quantityFormat.format(item.minStock)}
                    </td>
                    <td className="px-5 py-4 text-right">
                      {currency.format(
                        item.quantity * item.purchasePrice
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* SATIŞ KAYITLARI */}

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">

        <div className="border-b border-gray-100 p-5">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
              <Package size={21} />
            </span>

            <div>
              <h2 className="font-semibold">
                Satış kayıtları
              </h2>

              <p className="mt-1 text-sm text-gray-500">
                En yeni satışlar önce gösterilir.
              </p>
            </div>
          </div>
        </div>

        {sales.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">
            Henüz satış kaydı bulunmuyor.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-5 py-3 font-medium">
                    Tarih
                  </th>

                  <th className="px-5 py-3 font-medium">
                    Kasiyer
                  </th>

                  <th className="px-5 py-3 font-medium">
                    Ürün sayısı
                  </th>

                  <th className="px-5 py-3 font-medium">
                    Ödeme
                  </th>

                  <th className="px-5 py-3 text-right font-medium">
                    Tutar
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {sales.map((sale) => (
                  <tr
                    key={sale.id}
                    className="transition hover:bg-gray-50"
                  >
                    <td className="whitespace-nowrap px-5 py-4">
                      {dateFormat.format(
                        new Date(sale.createdAt)
                      )}
                    </td>

                    <td className="px-5 py-4">
                      {sale.cashier}
                    </td>

                    <td className="px-5 py-4">
                      {sale.items.length}
                    </td>

                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                          sale.paymentMethod === "CASH"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-blue-50 text-blue-700"
                        }`}
                      >
                        {sale.paymentMethod === "CASH"
                          ? "Nakit"
                          : "Kart"}
                      </span>
                    </td>

                    <td className="whitespace-nowrap px-5 py-4 text-right font-semibold">
                      {currency.format(sale.total)}
                    </td>
                  </tr>
                ))}
              </tbody>

              <tfoot className="border-t border-gray-200 bg-gray-50">
                <tr>
                  <td
                    colSpan={4}
                    className="px-5 py-4 font-semibold"
                  >
                    Genel toplam
                  </td>

                  <td className="whitespace-nowrap px-5 py-4 text-right font-bold">
                    {currency.format(revenue)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

    </div>
  );
}
