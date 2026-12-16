import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import {
  archiveSupplier,
  recordSupplierPayment,
  updateSupplier,
} from "../actions";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ purchasePage?: string | string[]; payment?: string; updated?: string; archived?: string; error?: string }>;
};

const PURCHASE_PAGE_SIZE = 20;
const unitLabels: Record<string, string> = {
  PIECE: "adet",
  KG: "kg",
  GRAM: "gram",
  LITER: "litre",
  METER: "metre",
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function money(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });
}

export default async function SupplierDetailPage({ params, searchParams }: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const requestedPage = Number.parseInt(first(query.purchasePage), 10);
  const purchasePage =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const [supplier, purchaseTotals, ledgerTotals, purchases, purchaseCount] =
    await Promise.all([
      prisma.supplier.findFirst({
        where: { id, storeId: user.storeId },
        include: {
          ledgerEntries: {
            where: { storeId: user.storeId },
            include: { purchase: { select: { invoiceNumber: true } } },
            orderBy: { createdAt: "desc" },
            take: 100,
          },
        },
      }),
      prisma.purchase.aggregate({
        where: { storeId: user.storeId, supplierId: id },
        _sum: { total: true },
      }),
      prisma.supplierLedgerEntry.groupBy({
        by: ["type"],
        where: { storeId: user.storeId, supplierId: id },
        _sum: { amount: true },
      }),
      prisma.purchase.findMany({
        where: { storeId: user.storeId, supplierId: id },
        include: {
          items: {
            select: {
              id: true,
              productName: true,
              quantity: true,
              unit: true,
              unitCost: true,
              lineTotal: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: (purchasePage - 1) * PURCHASE_PAGE_SIZE,
        take: PURCHASE_PAGE_SIZE,
      }),
      prisma.purchase.count({ where: { storeId: user.storeId, supplierId: id } }),
    ]);
  if (!supplier) notFound();
  const purchasePageCount = Math.max(
    1,
    Math.ceil(purchaseCount / PURCHASE_PAGE_SIZE),
  );
  const paymentTotal = Math.abs(
    Number(
      ledgerTotals.find((entry) => entry.type === "PAYMENT")?._sum.amount ?? 0,
    ),
  );

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/suppliers" className="text-sm font-medium text-emerald-700 hover:underline">
            ← Tedarikçiler
          </Link>
          <h1 className="mt-2 text-3xl font-bold text-gray-950">{supplier.name}</h1>
          <p className="mt-1 text-sm text-gray-600">
            {supplier.phone || "Telefon yok"} · {supplier.email || "E-posta yok"}
            {!supplier.active && " · Arşivlendi"}
          </p>
        </div>
      </header>

      {query.payment && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          Tedarikçi ödemesi kaydedildi.
        </p>
      )}
      {query.updated && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          Tedarikçi bilgileri güncellendi.
        </p>
      )}
      {query.archived && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          Tedarikçi arşivlendi; alış ve ödeme geçmişi korundu.
        </p>
      )}
      {query.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {query.error === "balance"
            ? "Ödeme tutarı kalan borcu aşamaz."
            : "İşlem tamamlanamadı. Bilgileri kontrol edip tekrar deneyin."}
        </p>
      )}

      <section className="grid gap-4 sm:grid-cols-3">
        <article className="rounded-xl border border-gray-200 bg-white p-5">
          <p className="text-sm text-gray-500">Toplam alış</p>
          <p className="mt-2 text-xl font-bold tabular-nums">
            {money(purchaseTotals._sum.total ?? 0)}
          </p>
        </article>
        <article className="rounded-xl border border-gray-200 bg-white p-5">
          <p className="text-sm text-gray-500">Toplam ödeme</p>
          <p className="mt-2 text-xl font-bold tabular-nums">
            {money(paymentTotal)}
          </p>
        </article>
        <article className="rounded-xl border border-amber-200 bg-amber-50 p-5">
          <p className="text-sm text-amber-800">Kalan borç</p>
          <p className="mt-2 text-xl font-bold tabular-nums text-amber-950">
            {money(supplier.balance)}
          </p>
        </article>
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <form action={updateSupplier} className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5">
          <h2 className="font-semibold">Tedarikçi bilgileri</h2>
          <input type="hidden" name="supplierId" value={supplier.id} />
          <input
            name="name"
            required
            minLength={2}
            maxLength={100}
            defaultValue={supplier.name}
            aria-label="Tedarikçi adı"
            className="w-full rounded-lg border px-3 py-2.5 text-sm"
          />
          <input
            name="phone"
            maxLength={30}
            defaultValue={supplier.phone ?? ""}
            aria-label="Telefon"
            placeholder="Telefon"
            className="w-full rounded-lg border px-3 py-2.5 text-sm"
          />
          <input
            name="email"
            type="email"
            maxLength={254}
            defaultValue={supplier.email ?? ""}
            aria-label="E-posta"
            placeholder="E-posta"
            className="w-full rounded-lg border px-3 py-2.5 text-sm"
          />
          <button className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white">
            Bilgileri güncelle
          </button>
        </form>

        <div className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5">
          <form action={recordSupplierPayment} className="space-y-3">
            <h2 className="font-semibold">Borç ödemesi kaydet</h2>
            <input type="hidden" name="idempotencyKey" value={randomUUID()} />
            <input type="hidden" name="supplierId" value={supplier.id} />
            <label className="block text-sm">
              Tutar
              <input
                name="amount"
                required
                inputMode="decimal"
                placeholder="0,00"
                className="mt-1 w-full rounded-lg border px-3 py-2.5"
              />
            </label>
            <label className="block text-sm">
              Ödeme yöntemi
              <select name="method" className="mt-1 w-full rounded-lg border px-3 py-2.5">
                <option value="CASH">Nakit</option>
                <option value="BANK_TRANSFER">Banka transferi</option>
                <option value="DEBIT_CARD">Banka kartı</option>
                <option value="CREDIT_CARD">Kredi kartı</option>
              </select>
            </label>
            <input
              name="note"
              maxLength={300}
              placeholder="Açıklama (isteğe bağlı)"
              className="w-full rounded-lg border px-3 py-2.5 text-sm"
            />
            <button className="rounded-lg bg-amber-700 px-4 py-2.5 text-sm font-semibold text-white">
              Ödemeyi kaydet
            </button>
          </form>
          {supplier.active && (
            <form action={archiveSupplier}>
              <input type="hidden" name="supplierId" value={supplier.id} />
              <button className="text-sm font-medium text-red-700 hover:underline">
                Tedarikçiyi arşivle
              </button>
            </form>
          )}
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 p-5">
          <h2 className="font-semibold">Alış geçmişi ({purchaseCount})</h2>
          <p className="mt-1 text-sm text-gray-500">
            Fatura tarihi, alınan ürünler, miktarlar ve birim alış maliyetleri.
          </p>
        </div>
        {purchases.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">
            Bu tedarikçi için alış faturası bulunmuyor.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-5 py-3">Tarih / fatura</th>
                  <th className="px-5 py-3">Ürünler</th>
                  <th className="px-5 py-3 text-right">Fatura toplamı</th>
                  <th className="px-5 py-3 text-right">İlk ödeme</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {purchases.map((purchase) => (
                  <tr key={purchase.id}>
                    <td className="whitespace-nowrap px-5 py-4">
                      {purchase.createdAt.toLocaleString("tr-TR")}
                      <span className="mt-1 block text-xs text-gray-500">
                        {purchase.invoiceNumber || "Fatura numarası yok"}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <ul className="space-y-1">
                        {purchase.items.map((item) => (
                          <li key={item.id}>
                            {item.productName} · {Number(item.quantity).toLocaleString("tr-TR")} {unitLabels[item.unit] ?? item.unit} × {money(item.unitCost)}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="px-5 py-4 text-right font-semibold tabular-nums">
                      {money(purchase.total)}
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums">
                      {money(purchase.paidAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {purchasePageCount > 1 && (
          <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3 text-sm">
            <Link
              aria-disabled={purchasePage <= 1}
              className={purchasePage <= 1 ? "pointer-events-none text-gray-300" : "text-emerald-700"}
              href={`/suppliers/${supplier.id}?purchasePage=${purchasePage - 1}`}
            >
              Önceki
            </Link>
            <span className="text-gray-500">
              Sayfa {purchasePage} / {purchasePageCount}
            </span>
            <Link
              aria-disabled={purchasePage >= purchasePageCount}
              className={purchasePage >= purchasePageCount ? "pointer-events-none text-gray-300" : "text-emerald-700"}
              href={`/suppliers/${supplier.id}?purchasePage=${purchasePage + 1}`}
            >
              Sonraki
            </Link>
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 p-5">
          <h2 className="font-semibold">Hesap ekstresi</h2>
          <p className="mt-1 text-sm text-gray-500">Son 100 değiştirilemez hareket</p>
        </div>
        {supplier.ledgerEntries.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">Henüz hareket yok.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-5 py-3">Tarih</th>
                  <th className="px-5 py-3">İşlem</th>
                  <th className="px-5 py-3">Belge / açıklama</th>
                  <th className="px-5 py-3 text-right">Değişim</th>
                  <th className="px-5 py-3 text-right">Bakiye</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {supplier.ledgerEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap px-5 py-4">
                      {entry.createdAt.toLocaleString("tr-TR")}
                    </td>
                    <td className="px-5 py-4">
                      {entry.type === "PURCHASE" ? "Alış faturası" : "Borç ödemesi"}
                    </td>
                    <td className="px-5 py-4">
                      {entry.purchase?.invoiceNumber || entry.note || "—"}
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums">
                      {money(entry.amount)}
                    </td>
                    <td className="px-5 py-4 text-right font-semibold tabular-nums">
                      {money(entry.balanceAfter)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
