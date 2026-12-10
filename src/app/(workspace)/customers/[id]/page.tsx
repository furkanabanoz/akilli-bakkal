import Link from "next/link";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { archiveCustomer, recordCustomerPayment, updateCustomer } from "../actions";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    created?: string;
    updated?: string;
    archived?: string;
    payment?: string;
    error?: string;
  }>;
};

function money(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });
}

export default async function CustomerAccountPage({
  params,
  searchParams,
}: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/customers");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [customer, ledgerTotals] = await Promise.all([
    prisma.customer.findFirst({
      where: { id, storeId: user.storeId },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        active: true,
        balance: true,
        ledgerEntries: {
          where: { storeId: user.storeId },
          orderBy: { createdAt: "desc" },
          take: 100,
          select: {
            id: true,
            type: true,
            amount: true,
            balanceAfter: true,
            method: true,
            note: true,
            createdAt: true,
            user: { select: { name: true } },
          },
        },
      },
    }),
    prisma.customerLedgerEntry.groupBy({
      by: ["type"],
      where: { customerId: id, storeId: user.storeId },
      _sum: { amount: true },
    }),
  ]);
  if (!customer) notFound();
  const totalCredit = Number(
    ledgerTotals.find((entry) => entry.type === "CREDIT_SALE")?._sum.amount ?? 0,
  );
  const totalPayments = Math.abs(
    Number(ledgerTotals.find((entry) => entry.type === "PAYMENT")?._sum.amount ?? 0),
  );
  const totalReturns = Math.abs(
    Number(ledgerTotals.find((entry) => entry.type === "SALE_RETURN")?._sum.amount ?? 0),
  );

  const notice = query.created
    ? "Müşteri oluşturuldu."
    : query.updated
      ? "Müşteri bilgileri güncellendi."
      : query.archived
        ? "Müşteri arşivlendi; hesap geçmişi korundu."
        : query.payment
          ? "Tahsilat kaydedildi."
          : "";

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/customers" className="text-sm font-medium text-emerald-700 hover:underline">
            ← Müşteri listesi
          </Link>
          <h1 className="mt-3 text-3xl font-bold text-gray-950">{customer.name}</h1>
          <p className="mt-1 text-sm text-gray-600">
            {customer.phone || "Telefon yok"} · {customer.email || "E-posta yok"}
            {!customer.active && " · Arşivlendi"}
          </p>
        </div>
        <section className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3">
          <p className="text-xs font-medium text-emerald-800">Güncel borç bakiyesi</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-950">
            {money(customer.balance)}
          </p>
        </section>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-sm text-gray-500">Toplam veresiye satış</p>
          <p className="mt-2 text-xl font-bold tabular-nums">{money(totalCredit)}</p>
        </article>
        <article className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-sm text-gray-500">Toplam tahsilat</p>
          <p className="mt-2 text-xl font-bold tabular-nums text-emerald-700">{money(totalPayments)}</p>
        </article>
        <article className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-sm text-gray-500">İade / iptal düzeltmesi</p>
          <p className="mt-2 text-xl font-bold tabular-nums">{money(totalReturns)}</p>
        </article>
        <article className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm text-amber-800">Kalan bakiye</p>
          <p className="mt-2 text-xl font-bold tabular-nums text-amber-950">{money(customer.balance)}</p>
        </article>
      </section>

      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {query.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {query.error === "balance"
            ? "Tahsilat borç bakiyesini aşamaz."
            : "Bilgileri kontrol edin veya işlemi tekrar deneyin."}
        </p>
      )}

      <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-gray-900">Müşteri bilgileri</h2>
        <form action={updateCustomer} className="mt-4 grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="customerId" value={customer.id} />
          <input name="name" required minLength={2} maxLength={100} defaultValue={customer.name} aria-label="Ad soyad" className="rounded-lg border px-3 py-2.5 text-sm" />
          <input name="phone" maxLength={30} defaultValue={customer.phone ?? ""} aria-label="Telefon" className="rounded-lg border px-3 py-2.5 text-sm" />
          <input name="email" type="email" maxLength={254} defaultValue={customer.email ?? ""} aria-label="E-posta" className="rounded-lg border px-3 py-2.5 text-sm" />
          <button className="rounded-lg border px-4 py-2 text-sm font-semibold sm:col-span-3 sm:justify-self-start">
            Bilgileri güncelle
          </button>
        </form>
      </section>

      {customer.balance.greaterThan(0) && (
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-gray-900">Borç tahsilatı</h2>
          <form action={recordCustomerPayment} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_2fr_auto]">
            <input type="hidden" name="customerId" value={customer.id} />
            <input type="hidden" name="idempotencyKey" value={randomUUID()} />
            <input name="amount" type="number" required min="0.01" step="0.01" max={Number(customer.balance)} placeholder="Tutar (₺)" aria-label="Tahsilat tutarı" className="rounded-lg border px-3 py-2.5 text-sm" />
            <select name="method" defaultValue="CASH" className="rounded-lg border bg-white px-3 py-2.5 text-sm">
              <option value="CASH">Nakit</option>
              <option value="CARD">Kart</option>
            </select>
            <input name="note" maxLength={300} placeholder="Açıklama (isteğe bağlı)" className="rounded-lg border px-3 py-2.5 text-sm" />
            <button className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white">
              Tahsil et
            </button>
          </form>
        </section>
      )}

      {customer.active && (
        <form action={archiveCustomer} className="flex justify-end">
          <input type="hidden" name="customerId" value={customer.id} />
          <button className="rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">
            Müşteriyi arşivle
          </button>
        </form>
      )}

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-5 py-4">
          <h2 className="font-semibold text-gray-900">Hesap ekstresi</h2>
          <p className="mt-1 text-xs text-gray-500">Son {customer.ledgerEntries.length} hareket</p>
        </div>
        {customer.ledgerEntries.length === 0 ? (
          <p className="p-10 text-center text-sm text-gray-500">Hesap hareketi bulunmuyor.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-5 py-3">Tarih</th>
                  <th className="px-5 py-3">İşlem</th>
                  <th className="px-5 py-3">Açıklama</th>
                  <th className="px-5 py-3 text-right">Tutar</th>
                  <th className="px-5 py-3 text-right">Bakiye</th>
                  <th className="px-5 py-3">İşlemi yapan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {customer.ledgerEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-5 py-3">{entry.createdAt.toLocaleString("tr-TR")}</td>
                    <td className="px-5 py-3">
                      {entry.type === "CREDIT_SALE" ? "Veresiye satış" : entry.type === "PAYMENT" ? `Tahsilat (${entry.method ?? "—"})` : "İade"}
                    </td>
                    <td className="px-5 py-3 text-gray-600">{entry.note || "—"}</td>
                    <td className={`px-5 py-3 text-right tabular-nums ${entry.amount.lessThan(0) ? "text-emerald-700" : "text-gray-900"}`}>
                      {money(entry.amount)}
                    </td>
                    <td className="px-5 py-3 text-right font-medium tabular-nums">{money(entry.balanceAfter)}</td>
                    <td className="px-5 py-3">{entry.user?.name ?? "Sistem"}</td>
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
