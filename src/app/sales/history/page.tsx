
import Link from "next/link";
import {
  ArrowLeft,
  ReceiptText,
  ShoppingBag,
  CalendarDays,
  UserRound,
} from "lucide-react";

import { requireUser } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import LogoutButton from "@/components/logout-button";
import { cancelSale, returnSale } from "../actions";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;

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

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function SalesHistoryPage({ searchParams }: Props) {
  const user = await requireUser();
  const params = await searchParams;
  const requestedPage = Number.parseInt(first(params.page), 10);
  const safeRequestedPage =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const totalCount = await prisma.sale.count({
    where: { storeId: user.storeId },
  });
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const page = Math.min(safeRequestedPage, totalPages);
  const sales = await prisma.sale.findMany({
    where: {
      storeId: user.storeId,
    },
    include: {
      user: {
        select: {
          name: true,
        },
      },
      items: {
        select: {
          id: true,
          productId: true,
          productName: true,
          unit: true,
          vatRate: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
          discountAmount: true,
        },
      },
      returns: { include: { items: true } },
    },
    orderBy: {
      createdAt: "desc",
    },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });

  const dateFormat = new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const totalSales = sales.reduce(
    (sum, sale) =>
      sum +
      Math.max(
        0,
        Number(sale.total) -
          sale.returns.reduce((returnsSum, entry) => returnsSum + Number(entry.total), 0),
      ),
    0,
  );
  const errorMessages: Record<string, string> = {
    validation: "İade veya iptal bilgilerini kontrol edin.",
    items: "İade edilecek ürün ve miktarları seçin.",
    quantity: "İade miktarı geçersiz veya satılan miktarı aşıyor.",
    sale: "Satış bulunamadı veya artık iade/iptal edilemez.",
    method: "İade ödeme yöntemi geçersiz.",
    amount: "İade tutarı geçersiz.",
    stock: "İade stoğu artırılırken stok üst sınırı aşıldı.",
    customer: "Veresiye müşteri hesabı bulunamadı.",
    balance: "Müşteri hesap bakiyesi sınırını aşıyor.",
    session: "Nakit/kart iadesi için önce kasa oturumu açın.",
  };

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
        {params.error && (
          <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
            {errorMessages[first(params.error)] || "İşlem tamamlanamadı."}
          </p>
        )}
        {params.reversed && (
          <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
            İade veya iptal kaydedildi; stok ve hesap hareketleri güncellendi.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <section className="rounded-2xl border border-gray-200 bg-white p-5">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-emerald-50 p-3 text-emerald-700">
                <ReceiptText size={21} />
              </span>

              <div>
                <p className="text-sm text-gray-500">
                  Bu sayfadaki satış kaydı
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
            {totalCount} toplam kayıt · Sayfa {page} / {totalPages}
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
                      <span className="mt-1 inline-block rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-700">
                        {{
                          COMPLETED: "Tamamlandı",
                          PARTIALLY_RETURNED: "Kısmi iade",
                          RETURNED: "İade edildi",
                          VOIDED: "İptal edildi",
                        }[sale.status]}
                      </span>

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
                          : sale.paymentMethod === "CARD"
                            ? "Kart ödemesi"
                            : "Veresiye"}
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
                              {Number(item.discountAmount) > 0 && (
                                <span className="rounded-md bg-emerald-50 px-2 py-1 text-xs text-emerald-700">
                                  İndirim: {currency(Number(item.discountAmount))}
                                </span>
                              )}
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

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 p-4">
                    <Link
                      href={`/sales/history/${sale.id}`}
                      className="text-sm font-semibold text-emerald-700 hover:underline"
                    >
                      Fişi aç / yazdır
                    </Link>
                    {(user.role === "OWNER" || user.role === "MANAGER") &&
                      (sale.status === "COMPLETED" ||
                        sale.status === "PARTIALLY_RETURNED") && (
                        <div className="flex flex-wrap gap-3">
                          <details className="text-sm">
                            <summary className="cursor-pointer font-semibold text-amber-800">
                              İade kaydet
                            </summary>
                            <form action={returnSale} className="mt-3 min-w-72 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                              <input type="hidden" name="saleId" value={sale.id} />
                              <input type="hidden" name="page" value={page} />
                              {sale.items.map((item) => {
                                const returned = sale.returns
                                  .flatMap((entry) => entry.items)
                                  .filter((entry) => entry.saleItemId === item.id)
                                  .reduce((sum, entry) => sum + Number(entry.quantity), 0);
                                const remaining = Math.max(0, Number(item.quantity) - returned);
                                return (
                                  <label key={item.id} className="flex items-center justify-between gap-3 text-xs">
                                    <span>{item.productName} · kalan {formatQuantity(remaining)}</span>
                                    <input type="hidden" name="saleItemId" value={item.id} />
                                    <input
                                      name={`quantity_${item.id}`}
                                      type="text"
                                      inputMode="decimal"
                                      defaultValue="0"
                                      aria-label={`${item.productName} iade miktarı`}
                                      className="w-20 rounded border px-2 py-1"
                                    />
                                  </label>
                                );
                              })}
                              <label className="block text-xs">
                                İade yöntemi
                                <select name="method" className="mt-1 w-full rounded border px-2 py-1.5">
                                  {sale.paymentMethod === "CREDIT" ? (
                                    <option value="CREDIT">Müşteri hesabına alacak</option>
                                  ) : (
                                    <>
                                      <option value="CASH">Nakit</option>
                                      <option value="CARD">Kart</option>
                                    </>
                                  )}
                                </select>
                              </label>
                              <input name="note" maxLength={300} placeholder="Açıklama" className="w-full rounded border px-2 py-1.5 text-xs" />
                              <button className="w-full rounded bg-amber-800 px-3 py-2 text-xs font-semibold text-white">
                                İadeyi kaydet
                              </button>
                            </form>
                          </details>
                          <details className="text-sm">
                            <summary className="cursor-pointer font-semibold text-red-700">
                              Satışı iptal et
                            </summary>
                            <form action={cancelSale} className="mt-3 min-w-64 space-y-2 rounded-xl border border-red-200 bg-red-50 p-3">
                              <input type="hidden" name="saleId" value={sale.id} />
                              <input type="hidden" name="page" value={page} />
                              {sale.items.map((item) => (
                                <input key={item.id} type="hidden" name="saleItemId" value={item.id} />
                              ))}
                              <input name="note" required minLength={3} maxLength={300} placeholder="İptal nedeni" className="w-full rounded border px-2 py-1.5 text-xs" />
                              <button className="w-full rounded bg-red-700 px-3 py-2 text-xs font-semibold text-white">
                                İptal et ve ters kayıt oluştur
                              </button>
                            </form>
                          </details>
                        </div>
                      )}
                      <nav aria-label="Satış geçmişi sayfaları" className="flex items-center justify-between gap-3">
                        {page > 1 ? (
                          <Link
                            href={`/sales/history?page=${page - 1}`}
                            className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium hover:bg-gray-50"
                          >
                            Önceki
                          </Link>
                        ) : (
                          <span className="rounded-lg border border-gray-100 px-4 py-2 text-sm text-gray-400">
                            Önceki
                          </span>
                        )}
                        {page < totalPages ? (
                          <Link
                            href={`/sales/history?page=${page + 1}`}
                            className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium hover:bg-gray-50"
                          >
                            Sonraki
                          </Link>
                        ) : (
                          <span className="rounded-lg border border-gray-100 px-4 py-2 text-sm text-gray-400">
                            Sonraki
                          </span>
                        )}
                      </nav>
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
