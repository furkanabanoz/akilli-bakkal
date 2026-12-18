
"use client";

import Link from "next/link";
import {
  Banknote,
  ShoppingCart,
  TrendingUp,
  Wallet,
  Package,
  Boxes,
  CircleAlert,
} from "lucide-react";
import { paymentMethodLabel } from "@/lib/payment-labels";

type ReportSale = {
  id: string;
  createdAt: string;
  total: number;
  returnedTotal: number;
  paymentMethod: "CASH" | "CARD" | "CREDIT" | "MIXED";
  payments: { method: "CASH" | "CARD" | "CREDIT" | "MIXED"; amount: number }[];
  status: "COMPLETED" | "PARTIALLY_RETURNED" | "RETURNED" | "VOIDED";
  cashier: string;
  items: {
    productName: string;
    quantity: number;
    lineTotal: number;
    unitCost: number | null;
  }[];
};

type ReportProduct = {
  productId: string;
  productName: string;
  quantity: number;
  revenue: number;
  grossProfit: number;
  unknownCostCount: number;
};

type ReportExpense = { category: string; amount: number };
type ReportPayment = { method: "CASH" | "CARD" | "CREDIT"; amount: number; count: number };
type ReportCashTotal = { method: string; amount: number };
type ReportSummary = {
  salesCount: number;
  grossSales: number;
  discounts: number;
  netRevenue: number;
  netSales: number;
  costOfGoods: number;
  grossMargin: number | null;
  grossProfit: number;
  unknownCostCount: number;
  expenses: number;
  netProfit: number;
  expenseCount: number;
};

type ReportInventory = {
  productName: string;
  quantity: number;
  purchasePrice: number;
  inventoryValue: number | null;
  valuationMismatch: boolean;
  minStock: number;
};

type ReportDashboardProps = {
  sales: ReportSale[];
  inventory: ReportInventory[];
  products: ReportProduct[];
  expenses: ReportExpense[];
  cashTotals: ReportCashTotal[];
  payments: ReportPayment[];
  summary: ReportSummary;
  from: string;
  to: string;
  page: number;
  totalPages: number;
  pageUrlBase: string;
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
  products,
  expenses,
  cashTotals,
  payments,
  summary,
  from,
  to,
  page,
  totalPages,
  pageUrlBase,
}: ReportDashboardProps) {
    const pageUrl = (value: number) =>
    `${pageUrlBase}&page=${value}`;
  const cashSales = payments.filter((payment) => payment.method === "CASH");
  const cardSales = payments.filter((payment) => payment.method === "CARD");
  const creditSales = payments.filter((payment) => payment.method === "CREDIT");
  const cashTotal = cashSales.reduce((sum, payment) => sum + payment.amount, 0);
  const cardTotal = cardSales.reduce((sum, payment) => sum + payment.amount, 0);
  const creditTotal = creditSales.reduce((sum, payment) => sum + payment.amount, 0);
  // STOK HESAPLAMALARI

  const totalStock = inventory.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  const stockValue = inventory.reduce(
    (sum, item) =>
      sum + (item.valuationMismatch
        ? 0
        : item.inventoryValue ?? item.quantity * item.purchasePrice),
    0
  );

  const estimatedStockCount = inventory.filter(
    (item) => item.inventoryValue === null &&
      !item.valuationMismatch && item.quantity > 0
  ).length;

  const invalidStockCount = inventory.filter(
    (item) => item.valuationMismatch
  ).length;

  const lowStock = inventory.filter(
    (item) => item.quantity <= item.minStock
  );

  const stats = [
    {
      label: "Toplam satış",
      value: String(summary.salesCount),
      description: "Gerçekleşen işlem sayısı",
      icon: ShoppingCart,
    },
    {
      label: "Net ciro (KDV dahil)",
      value: currency.format(summary.netRevenue),
      description: "İade ve iptaller düşüldükten sonra",
      icon: Banknote,
    },
    {
      label: "Net satış geliri",
      value: currency.format(summary.netSales),
      description: "KDV hariç satış geliri",
      icon: Banknote,
    },
    {
      label: "Satılan malın maliyeti",
      value: summary.unknownCostCount > 0
        ? "Maliyet eksik"
        : currency.format(summary.costOfGoods),
      description: "İade maliyetleri düşüldükten sonra",
      icon: Package,
    },
    {
      label: "Brüt kâr",
      value: summary.unknownCostCount > 0
        ? "Hesaplanamadı"
        : currency.format(summary.grossProfit),
      description: summary.unknownCostCount > 0
        ? `${summary.unknownCostCount} kalemde maliyet eksik`
        : "KDV hariç gelir eksi satış maliyeti",
      icon: TrendingUp,
    },
    {
      label: "Brüt kâr marjı",
      value: summary.grossMargin === null
        ? "—"
        : `%${summary.grossMargin.toLocaleString("tr-TR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}`,
      description: "Brüt kârın net satış gelirine oranı",
      icon: TrendingUp,
    },
    {
      label: "Tahmini faaliyet sonucu",
      value: summary.unknownCostCount > 0
        ? "Hesaplanamadı"
        : currency.format(summary.netProfit),
      description: `${currency.format(summary.expenses)} kayıtlı gider düşüldü`,
      icon: Wallet,
    },
    {
      label: "İndirim",
      value: currency.format(summary.discounts),
      description: "Seçilen dönemde satışlarda uygulanan indirim",
      icon: ShoppingCart,
    },
    {
      label: "Gider",
      value: currency.format(summary.expenses),
      description: `${summary.expenseCount} gider kaydı`,
      icon: Banknote,
    },
    {
      label: "Toplam stok",
      value: quantityFormat.format(totalStock),
      description: `${inventory.length} aktif ürün`,
      icon: Boxes,
    },
    {
      label: "Stok değeri",
      value: invalidStockCount > 0
        ? "Kontrol gerekli"
        : currency.format(stockValue),
      description: invalidStockCount > 0
        ? `${invalidStockCount} üründe değerleme tutarsız`
        : estimatedStockCount > 0
          ? `${estimatedStockCount} ürün tahmini maliyet içeriyor`
          : "Finansal stok değeri",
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
    <div className="space-y-4">

      {/* İSTATİSTİK KARTLARI */}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {stats.map((stat) => {
          const Icon = stat.icon;

          return (
            <article
              key={stat.label}
              className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-600">
                  {stat.label}
                </p>

                <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
                  <Icon size={20} />
                </span>
              </div>

              <p className="mt-2 break-words text-xl font-bold">
                {stat.value}
              </p>

              <p className="mt-2 text-xs text-gray-600">
                {stat.description}
              </p>
            </article>
          );
        })}
      </section>

      {/* ÖDEME YÖNTEMLERİ */}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">

        <article className="rounded-xl border border-gray-200 bg-white p-4">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-emerald-50 p-3 text-emerald-700">
              <Wallet size={21} />
            </span>

            <div>
              <p className="text-sm text-gray-600">
                Nakit satışları
              </p>

              <p className="mt-1 text-xl font-bold">
                {currency.format(cashTotal)}
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm text-gray-600">
            {cashSales.reduce((sum, payment) => sum + payment.count, 0)} satışta kullanıldı
          </p>
        </article>

        <article className="rounded-xl border border-gray-200 bg-white p-4">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-blue-50 p-3 text-blue-700">
              <Banknote size={21} />
            </span>

            <div>
              <p className="text-sm text-gray-600">
                Kart satışları
              </p>

              <p className="mt-1 text-xl font-bold">
                {currency.format(cardTotal)}
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm text-gray-600">
            {cardSales.reduce((sum, payment) => sum + payment.count, 0)} satışta kullanıldı
          </p>
        </article>

        <article className="rounded-xl border border-gray-200 bg-white p-4">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-amber-50 p-3 text-amber-700">
              <ShoppingCart size={21} />
            </span>

            <div>
              <p className="text-sm text-gray-600">
                Veresiye satışları
              </p>

              <p className="mt-1 text-xl font-bold">
                {currency.format(creditTotal)}
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm text-gray-600">
            {creditSales.reduce((sum, payment) => sum + payment.count, 0)} satışta kullanıldı
          </p>
        </article>

      </section>

      <section className="grid gap-3 xl:grid-cols-2">
        <article className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 p-4">
            <h2 className="font-semibold">Ürün performansı</h2>
            <p className="mt-1 text-sm text-gray-600">Satışlar ve iadeler birlikte hesaplanır · İlk 100 ürün</p>
          </div>
          {products.length === 0 ? (
            <p className="p-8 text-center text-sm text-gray-600">Bu dönemde ürün hareketi yok.</p>
          ) : (
            <div role="region" aria-label="Ürün performansı" tabIndex={0} className="max-h-[440px] overflow-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700">
              <table className="[&_.text-right]:whitespace-nowrap w-full min-w-[620px] text-left text-sm">
                <thead className="sticky top-0 bg-gray-50 text-gray-600">
                  <tr>
                    <th scope="col" className="px-4 py-3">Ürün</th>
                    <th scope="col" className="px-4 py-3 text-right">Net miktar</th>
                    <th scope="col" className="px-4 py-3 text-right">Net satış</th>
                    <th scope="col" className="px-4 py-3 text-right">Tahmini brüt kâr</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {products.map((product) => (
                    <tr key={product.productId}>
                      <td className="px-4 py-3 font-medium">{product.productName}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{quantityFormat.format(product.quantity)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{currency.format(product.revenue)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {product.unknownCostCount > 0 ? "Maliyet eksik" : currency.format(product.grossProfit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        <article className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 p-4">
            <h2 className="font-semibold">Gider ve kasa hareketleri</h2>
            <p className="mt-1 text-sm text-gray-600">Dönem aralığı: {from} – {to}</p>
          </div>
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold">Gider kategorileri</h3>
              {expenses.length === 0 ? (
                <p className="mt-3 text-sm text-gray-600">Gider kaydı yok.</p>
              ) : (
                <ul className="mt-3 space-y-2 text-sm">
                  {expenses.map((expense) => (
                    <li key={expense.category} className="flex justify-between gap-3">
                      <span>{expense.category}</span><span className="font-medium">{currency.format(expense.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold">Net kasa hareketi</h3>
              {cashTotals.length === 0 ? (
                <p className="mt-3 text-sm text-gray-600">Kasa hareketi yok.</p>
              ) : (
                <ul className="mt-3 space-y-2 text-sm">
                  {cashTotals.map((movement) => (
                    <li key={movement.method} className="flex justify-between gap-3">
                      <span>{movement.method === "CASH" ? "Nakit" : movement.method === "CARD" ? "Kart" : movement.method}</span>
                      <span className="font-medium">{currency.format(movement.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </article>
      </section>

      {/* KRİTİK STOKLAR */}

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">

        <div className="border-b border-gray-100 p-4">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-amber-50 p-2.5 text-amber-700">
              <CircleAlert size={21} />
            </span>

            <div>
              <h2 className="font-semibold">
                Kritik stok raporu
              </h2>

              <p className="mt-1 text-sm text-gray-600">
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
          <div role="region" aria-label="Kritik stok raporu" tabIndex={0} className="overflow-x-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700">
            <table className="[&_.text-right]:whitespace-nowrap w-full min-w-[580px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Ürün
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Mevcut stok
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Minimum stok
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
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
                      {item.valuationMismatch
                        ? "Kontrol gerekli"
                        : currency.format(
                            item.inventoryValue ??
                              item.quantity * item.purchasePrice
                          )}
                      {!item.valuationMismatch &&
                        item.inventoryValue === null &&
                        item.quantity > 0 && (
                          <span className="block text-xs text-gray-600">
                            Tahmini
                          </span>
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

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">

        <div className="border-b border-gray-100 p-4">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
              <Package size={21} />
            </span>

            <div>
              <h2 className="font-semibold">
                Satış kayıtları
              </h2>

              <p className="mt-1 text-sm text-gray-600">
                En yeni satışlar önce gösterilir. Sayfa başına 100 kayıt.
              </p>
            </div>
          </div>
        </div>

        {sales.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-600">
            Henüz satış kaydı bulunmuyor.
          </p>
        ) : (
          <div role="region" aria-label="Satış kayıtları" tabIndex={0} className="overflow-x-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700">
            <table className="[&_.text-right]:whitespace-nowrap w-full min-w-[580px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Tarih
                  </th>

                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Kasiyer
                  </th>

                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Ürün miktarı
                  </th>

                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Ödeme
                  </th>

                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Durum
                  </th>

                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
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
                      {quantityFormat.format(
                        sale.items.reduce((sum, item) => sum + item.quantity, 0),
                      )}
                    </td>

                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                          sale.paymentMethod === "CASH"
                            ? "bg-emerald-50 text-emerald-700"
                            : sale.paymentMethod === "CARD"
                              ? "bg-blue-50 text-blue-700"
                              : sale.paymentMethod === "MIXED"
                                ? "bg-blue-50 text-blue-700"
                                : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {sale.payments.length > 1
                          ? sale.payments
                              .map(
                                (payment) =>
                                  `${paymentMethodLabel(payment.method)} ${currency.format(payment.amount)}`,
                              )
                              .join(" · ")
                          : paymentMethodLabel(sale.paymentMethod)}
                      </span>
                    </td>

                    <td className="px-5 py-4">
                      {sale.status === "VOIDED"
                        ? "İptal edildi"
                        : sale.status === "RETURNED"
                          ? "İade edildi"
                          : sale.status === "PARTIALLY_RETURNED"
                            ? "Kısmi iade"
                            : "Tamamlandı"}
                    </td>

                    <td className="whitespace-nowrap px-5 py-4 text-right font-semibold">
                      {currency.format(sale.total)}
                      {sale.returnedTotal > 0 && (
                        <span className="mt-1 block text-xs font-normal text-rose-700">
                          İade: {currency.format(sale.returnedTotal)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>

              <tfoot className="border-t border-gray-200 bg-gray-50">
                <tr>
                  <td
                    colSpan={5}
                    className="px-5 py-4 font-semibold"
                  >
                    Dönem net cirosu (KDV dahil)
                  </td>

                  <td className="whitespace-nowrap px-5 py-4 text-right font-bold">
                    {currency.format(summary.netRevenue)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-5 py-4">
          <span className="text-sm text-gray-600">
            Sayfa {page} / {totalPages}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Link
                href={pageUrl(page - 1)}
                className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium hover:bg-gray-50"
              >
                Önceki
              </Link>
            ) : (
              <span className="rounded-lg border border-gray-100 px-3 py-2 text-sm text-gray-400">
                Önceki
              </span>
            )}
            {page < totalPages ? (
              <Link
                href={pageUrl(page + 1)}
                className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium hover:bg-gray-50"
              >
                Sonraki
              </Link>
            ) : (
              <span className="rounded-lg border border-gray-100 px-3 py-2 text-sm text-gray-400">
                Sonraki
              </span>
            )}
          </div>
        </div>
      </section>

    </div>
  );
}
