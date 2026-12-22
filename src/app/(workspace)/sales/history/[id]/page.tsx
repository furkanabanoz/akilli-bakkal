import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspaceUser } from "@/lib/auth-guard";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { paymentMethodLabel } from "@/lib/payment-labels";
import PrintButton from "./print-button";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };

const currency = (value: unknown) =>
  Number(value).toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });
const receiptDate = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "medium",
});

const unitLabels: Record<string, string> = {
  PIECE: "adet",
  KG: "kg",
  GRAM: "gram",
  LITER: "litre",
  METER: "metre",
};

const statusLabels = {
  COMPLETED: "Tamamlandı",
  PARTIALLY_RETURNED: "Kısmi iade",
  RETURNED: "İade edildi",
  VOIDED: "İptal edildi",
};

export default async function SaleReceiptPage({ params }: Props) {
  const user = await requireWorkspaceUser("/sales/history");
  const { id } = await params;
  const sale = await prisma.sale.findFirst({
    where: { id, storeId: user.storeId },
    include: {
      user: { select: { name: true } },
      customer: { select: { name: true } },
      items: true,
      payments: { select: { method: true, amount: true } },
      returns: {
        include: {
          items: true,
          payments: { select: { method: true, amount: true } },
          user: { select: { name: true } },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!sale) notFound();

  const store = await prisma.store.findUnique({
    where: { id: user.storeId },
    select: { name: true },
  });
  const zero = new Prisma.Decimal(0);
  const returnedTotal = sale.returns.reduce((sum, entry) => sum.plus(entry.total), zero);
  const vatTotal = sale.items.reduce((sum, item) =>
    sum.plus(item.lineTotal.mul(item.vatRate).div(item.vatRate.plus(100))), zero,
  ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  return (
    <main data-ui-page="pos" className="mx-auto min-h-screen max-w-xl bg-background px-5 py-8 text-foreground print:max-w-none print:px-0 print:py-0">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/sales/history" className="inline-flex min-h-11 items-center text-sm font-medium text-emerald-700 hover:underline">
          ← Satış geçmişi
        </Link>
        <PrintButton />
      </header>

      <article id="sale-receipt" className="rounded-2xl border border-border bg-card p-4 tabular-nums [overflow-wrap:anywhere] sm:p-6 print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black">
        <header className="border-b border-dashed border-gray-300 pb-4 text-center">
          <h1 className="text-xl font-bold">{store?.name || "Mağaza"}</h1>
          <p className="mt-1 text-sm">Satış fişi</p>
          <p className="mt-2 text-xs text-gray-600">
            {receiptDate.format(sale.createdAt)}
          </p>
          <p className="mt-1 text-xs text-gray-600">İşlem: {sale.id}</p>
        </header>

        <section className="border-b border-dashed border-gray-300 py-4 text-sm">
          <div className="flex justify-between"><span>Kasiyer</span><span>{sale.user.name}</span></div>
          <div className="mt-1 flex justify-between gap-4">
            <span>Ödeme</span>
            <span className="text-right">
              {sale.payments
                .map(
                  (payment) =>
                    `${paymentMethodLabel(payment.method)} ${currency(payment.amount)}`,
                )
                .join(" · ") || paymentMethodLabel(sale.paymentMethod)}
            </span>
          </div>
          {sale.customer && <div className="mt-1 flex justify-between"><span>Müşteri</span><span>{sale.customer.name}</span></div>}
          <div className="mt-1 flex justify-between"><span>Durum</span><span>{statusLabels[sale.status]}</span></div>
        </section>

        <section className="space-y-3 border-b border-dashed border-gray-300 py-4">
          {sale.items.map((item) => (
            <div key={item.id} className="text-sm">
              <div className="font-medium">{item.productName}</div>
              <div className="mt-1 flex justify-between gap-3 text-gray-600">
                <span>{Number(item.quantity).toLocaleString("tr-TR")} {unitLabels[item.unit] || item.unit} × {currency(item.unitPrice)}</span>
                <span className="shrink-0 font-semibold">{currency(item.lineTotal)}</span>
              </div>
              {Number(item.discountAmount) > 0 && (
                <div className="flex justify-between text-xs text-emerald-700">
                  <span>İndirim</span><span>-{currency(item.discountAmount)}</span>
                </div>
              )}
            </div>
          ))}
        </section>

        <section className="space-y-2 border-b border-dashed border-gray-300 py-4 text-sm">
          <div className="flex justify-between"><span>Ara toplam</span><span>{currency(sale.subtotal)}</span></div>
          <div className="flex justify-between"><span>İndirim</span><span>-{currency(sale.discountTotal)}</span></div>
          <div className="flex justify-between"><span>Toplama dahil KDV</span><span>{currency(vatTotal)}</span></div>
          <div className="flex justify-between text-base font-bold"><span>Ödenecek</span><span>{currency(sale.total)}</span></div>
          {sale.cashReceived !== null && (
            <>
              <div className="flex justify-between"><span>Alınan nakit</span><span>{currency(sale.cashReceived)}</span></div>
              <div className="flex justify-between"><span>Para üstü</span><span>{currency(sale.changeDue)}</span></div>
            </>
          )}
        </section>

        {sale.returns.length > 0 && (
          <section className="space-y-3 border-b border-dashed border-gray-300 py-4 text-sm">
            <h2 className="font-semibold">İade / iptal hareketleri</h2>
            {sale.returns.map((entry) => (
              <div key={entry.id} className="space-y-1">
                <div className="flex justify-between gap-3">
                  <span>
                    {entry.type === "CANCELLATION" ? "İptal" : "İade"} ·{" "}
                    {receiptDate.format(entry.createdAt)}
                  </span>
                  <span>-{currency(entry.total)}</span>
                </div>
                <p className="text-xs text-gray-600">
                  {entry.payments
                    .map(
                      (payment) =>
                        `${paymentMethodLabel(payment.method)} ${currency(payment.amount)}`,
                    )
                    .join(" · ")}
                </p>
              </div>
            ))}
            <div className="flex justify-between font-semibold">
              <span>Net tahsilat</span>
              <span>{currency(sale.total.minus(returnedTotal))}</span>
            </div>
          </section>
        )}

        <footer className="pt-4 text-center text-xs text-gray-500">
          Satış özeti · Mali fiş veya fatura değildir.
        </footer>
      </article>
    </main>
  );
}
