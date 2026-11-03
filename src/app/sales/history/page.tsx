
import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import {
  ArrowLeft,
  ReceiptText,
  ShoppingBag,
  CalendarDays,
  UserRound,
} from "lucide-react";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import LogoutButton from "@/components/logout-button";

export const dynamic = "force-dynamic";

const currency = (amount: number) =>
  amount.toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });

const unitLabels: Record<string, string> = {
  PIECE: "adet",
  KG: "kg",
  GRAM: "gram",
  LITER: "litre",
  METER: "metre",
};

function formatQuantity(quantity: number) {
  return quantity.toLocaleString("tr-TR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

function calculateVat(gross: number, rate: number) {
  if (rate <= 0) return 0;

  return gross - gross / (1 + rate / 100);
}

export default async function SalesHistoryPage() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id || !session.user.storeId) {
    redirect("/login");
  }

  const sales = await prisma.sale.findMany({
    where: {
      storeId: session.user.storeId,
    },
    include: {
      user: {
        select: {
          name: true,
        },
      },
      items: {
        select: {
          productName: true,
          unit: true,
          vatRate: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 100,
  });

  const dateFormat = new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const totalSales = sales.reduce(
    (sum, sale) => sum + Number(sale.total),
    0,
  );

  return (
    <main className="min-h-screen bg-[#f7f8fa] text-[#202923]">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 bg-white px-4 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <Link
            href="/sales"
            aria-label="Satış ekranına dön"
            className="rounded-xl border border-gray-200 p-2 hover:bg-gray-50"
          >
            <ArrowLeft size={19} />
          </Link>

          <div>
            <h1 className="text-xl font-bold">
              Satış geçmişi
            </h1>

            <p className="mt-1 text-sm text-gray-500">
              Son 100 satış işlemi
            </p>
          </div>
        </div>

        <LogoutButton />
      </header>

      <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-8">
        <div className="grid gap-4 sm:grid-cols-2">
          <section className="rounded-2xl border border-gray-200 bg-white p-5">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-emerald-50 p-3 text-emerald-700">
                <ReceiptText size={21} />
              </span>

              <div>
                <p className="text-sm text-gray-500">
                  Satış kaydı
                </p>

                <p className="text-2xl font-bold">
                  {sales.length}
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-gray-200 bg-white p-5">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-blue-50 p-3 text-blue-700">
                <ShoppingBag size={21} />
              </span>

              <div>
                <p className="text-sm text-gray-500">
                  Gösterilen satışların toplamı
                </p>

                <p className="text-2xl font-bold">
                  {currency(totalSales)}
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-500">
            Son {sales.length} kayıt gösteriliyor.
          </p>

          <Link
            href="/sales"
            className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            Yeni satış
          </Link>
        </div>

        {sales.length === 0 ? (
          <section className="rounded-2xl border border-gray-200 bg-white p-12 text-center">
            <ReceiptText
              size={36}
              className="mx-auto text-gray-400"
            />

            <h2 className="mt-4 font-semibold">
              Henüz satış yok
            </h2>

            <p className="mt-2 text-sm text-gray-500">
              Tamamlanan satışlar burada görünecek.
            </p>
          </section>
        ) : (
          <div className="space-y-4">
            {sales.map((sale) => {
              const totalVat = sale.items.reduce(
                (sum, item) =>
                  sum +
                  calculateVat(
                    Number(item.lineTotal),
                    Number(item.vatRate),
                  ),
                0,
              );

              const itemCount = sale.items.reduce(
                (sum, item) =>
                  sum + Number(item.quantity),
                0,
              );

              return (
                <article
                  key={sale.id}
                  className="overflow-hidden rounded-2xl border border-gray-200 bg-white"
                >
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-100 p-4 sm:p-5">
                    <div>
                      <p className="font-semibold">
                        Satış #{sale.id.slice(-8).toUpperCase()}
                      </p>

                      <div className="mt-2 flex flex-wrap gap-3 text-xs text-gray-500">
                        <span className="flex items-center gap-1">
                          <CalendarDays size={13} />
                          {dateFormat.format(sale.createdAt)}
                        </span>

                        <span className="flex items-center gap-1">
                          <UserRound size={13} />
                          {sale.user.name}
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="text-xl font-bold">
                        {currency(Number(sale.total))}
                      </p>

                      <span className="mt-1 inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800">
                        {sale.paymentMethod === "CASH"
                          ? "Nakit ödeme"
                          : "Kart ödemesi"}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap justify-between gap-2 bg-gray-50 px-4 py-3 text-xs text-gray-500 sm:px-5">
                    <span>
                      {sale.items.length} farklı ürün
                    </span>

                    <span>
                      Toplam miktar: {formatQuantity(itemCount)}
                    </span>
                  </div>

                  <div className="divide-y divide-gray-100 px-4 sm:px-5">
                    {sale.items.map((item, index) => {
                      const gross = Number(item.lineTotal);
                      const rate = Number(item.vatRate);
                      const vat = calculateVat(gross, rate);

                      return (
                        <div
                          key={`${sale.id}-${index}`}
                          className="flex flex-wrap items-center justify-between gap-3 py-4"
                        >
                          <div className="min-w-0">
                            <p className="font-medium">
                              {item.productName}
                            </p>

                            <p className="mt-1 text-sm text-gray-500">
                              {formatQuantity(Number(item.quantity))}{" "}
                              {unitLabels[item.unit] ?? item.unit}
                              {" × "}
                              {currency(Number(item.unitPrice))}
                            </p>

                            <div className="mt-2 flex flex-wrap gap-2">
                              <span className="rounded-md bg-gray-100 px-2 py-1 text-xs text-gray-600">
                                KDV dahil
                              </span>

                              <span className="rounded-md bg-blue-50 px-2 py-1 text-xs text-blue-700">
                                KDV %{rate}
                              </span>

                              <span className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800">
                                KDV: {currency(vat)}
                              </span>
                            </div>
                          </div>

                          <p className="shrink-0 font-semibold">
                            {currency(gross)}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <div className="border-t border-gray-100 bg-gray-50 px-4 py-4 sm:px-5">
                    <div className="flex justify-between text-sm text-gray-500">
                      <span>Toplam KDV</span>
                      <span>{currency(totalVat)}</span>
                    </div>

                    <div className="mt-2 flex justify-between text-sm text-gray-500">
                      <span>KDV hariç tutar</span>
                      <span>
                        {currency(Number(sale.total) - totalVat)}
                      </span>
                    </div>

                    <div className="mt-3 flex justify-between border-t border-gray-200 pt-3 font-bold">
                      <span>Genel toplam (KDV dahil)</span>

                      <span className="text-lg text-emerald-800">
                        {currency(Number(sale.total))}
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
