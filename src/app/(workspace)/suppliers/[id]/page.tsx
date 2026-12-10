import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import {
  archiveSupplier,
  recordSupplierPayment,
  updateSupplier,
} from "../actions";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

function money(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });
}

export default async function SupplierDetailPage({ params }: Props) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const { id } = await params;
  const supplier = await prisma.supplier.findFirst({
    where: { id, storeId: user.storeId },
    include: {
      ledgerEntries: {
        where: { storeId: user.storeId },
        include: { purchase: { select: { invoiceNumber: true } } },
        orderBy: { createdAt: "desc" },
        take: 100,
      },
    },
  });
  if (!supplier) notFound();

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
          </p>
        </div>
        <div className="rounded-xl bg-amber-50 px-4 py-3 text-right">
          <p className="text-xs text-amber-800">Borç bakiyesi</p>
          <p className="text-xl font-bold text-amber-950">{money(supplier.balance)}</p>
        </div>
      </header>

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
                <option value="CARD">Kart</option>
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
