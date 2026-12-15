
import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { createSupplier, restoreSupplier, deleteArchivedSupplier } from "./actions";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;

type Props = {
  searchParams: Promise<{
    q?: string | string[];
    page?: string | string[];
    tab?: string | string[];
    error?: string | string[];
    archived?: string | string[];
    restored?: string | string[];
    deleted?: string | string[];
    created?: string | string[];
  }>;
};

function param(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function money(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });
}

export default async function SuppliersPage({ searchParams }: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
  const params = await searchParams;

  const query = param(params.q).trim().slice(0, 100);
  const tab = param(params.tab) === "archived" ? "archived" : "active";

  const requestedPage = Number.parseInt(param(params.page), 10);
  const page = Number.isFinite(requestedPage)
    ? Math.max(1, requestedPage)
    : 1;

  const where = {
    storeId: user.storeId,
    active: tab === "active",
    ...(query
      ? {
          OR: [
            { name: { contains: query, mode: "insensitive" as const } },
            { phone: { contains: query } },
            { email: { contains: query, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [suppliers, count] = await Promise.all([
    prisma.supplier.findMany({
      where,
      select: {
        id: true,
        name: true,
        phone: true,
        active: true,
        balance: true,
        purchases: { select: { id: true }, take: 1 },
        ledgerEntries: { select: { id: true }, take: 1 },
      },
      orderBy: { name: "asc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.supplier.count({ where }),
  ]);

  const pageCount = Math.max(1, Math.ceil(count / PAGE_SIZE));

  return (
    <main className="mx-auto min-h-screen max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-emerald-700">Tedarikçiler</p>
          <h1 className="mt-1 text-3xl font-bold text-gray-950">
            Tedarikçi hesapları
          </h1>
          <p className="mt-2 text-sm text-gray-600">
            Tedarikçileri, alış faturalarını ve borç bakiyelerini yönetin.
          </p>
        </div>

        <Link
          href="/purchases"
          className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          Alış faturası oluştur
        </Link>
      </header>

      {params.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {param(params.error) === "cannot-delete"
            ? "Bu tedarikçinin alış veya ödeme geçmişi var. Kalıcı olarak silinemez."
            : "İşlem tamamlanamadı. Bilgileri kontrol edin."}
        </p>
      )}

      {params.archived && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Tedarikçi arşivlendi.</p>}
      {params.restored && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Tedarikçi geri yüklendi.</p>}
      {params.deleted && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Tedarikçi kalıcı olarak silindi.</p>}
      {params.created && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Tedarikçi oluşturuldu.</p>}

      {tab === "active" && (
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-gray-900">Tedarikçi ekle</h2>
          <form action={createSupplier} className="mt-4 grid gap-3 md:grid-cols-4">
            <input name="name" required minLength={2} maxLength={100} placeholder="Tedarikçi adı" aria-label="Tedarikçi adı" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
            <input name="phone" maxLength={30} placeholder="Telefon" aria-label="Telefon" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
            <input name="email" type="email" maxLength={254} placeholder="E-posta" aria-label="E-posta" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
            <button className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
              Tedarikçiyi kaydet
            </button>
          </form>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 p-4">
          <Link
            href="/suppliers?tab=active"
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "active" ? "bg-emerald-700 text-white" : "bg-gray-100 text-gray-700"}`}
          >
            Aktif tedarikçiler
          </Link>
          <Link
            href="/suppliers?tab=archived"
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "archived" ? "bg-emerald-700 text-white" : "bg-gray-100 text-gray-700"}`}
          >
            Arşivlenenler
          </Link>
        </div>

        <div className="flex flex-col gap-3 border-b border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-semibold text-gray-900">
            {count} {tab === "active" ? "aktif tedarikçi" : "arşivlenmiş tedarikçi"}
          </h2>
          <form action="/suppliers" method="GET" className="flex gap-2">
            <input type="hidden" name="tab" value={tab} />
            <input name="q" defaultValue={query} placeholder="Ad, telefon veya e-posta ara" className="min-w-0 rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            <button className="rounded-lg border px-3 py-2 text-sm font-medium">Ara</button>
          </form>
        </div>

        {suppliers.length === 0 ? (
          <p className="p-10 text-center text-sm text-gray-500">
            {tab === "active" ? "Aktif tedarikçi bulunamadı." : "Arşivlenmiş tedarikçi bulunamadı."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-5 py-3">Tedarikçi</th>
                  <th className="px-5 py-3">Telefon</th>
                  <th className="px-5 py-3 text-right">Borç bakiyesi</th>
                  <th className="px-5 py-3">Hesap</th>
                  {tab === "archived" && <th className="px-5 py-3">İşlemler</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {suppliers.map((supplier) => {
                  const hasHistory =
                    supplier.purchases.length > 0 ||
                    supplier.ledgerEntries.length > 0;

                  return (
                    <tr key={supplier.id}>
                      <td className="px-5 py-4 font-medium text-gray-900">{supplier.name}</td>
                      <td className="px-5 py-4 text-gray-600">{supplier.phone || "—"}</td>
                      <td className="px-5 py-4 text-right font-semibold tabular-nums">{money(supplier.balance)}</td>
                      <td className="px-5 py-4">
                        <Link href={`/suppliers/${supplier.id}`} className="font-semibold text-emerald-700 hover:underline">Ekstre</Link>
                      </td>
                      {tab === "archived" && (
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <form action={restoreSupplier}>
                              <input type="hidden" name="supplierId" value={supplier.id} />
                              <button className="font-semibold text-emerald-700 hover:underline">Geri yükle</button>
                            </form>
                            {!hasHistory && (
                              <form action={deleteArchivedSupplier}>
                                <input type="hidden" name="supplierId" value={supplier.id} />
                                <button className="font-semibold text-red-700 hover:underline">Kalıcı sil</button>
                              </form>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3 text-sm">
          <Link
            aria-disabled={page <= 1}
            className={page <= 1 ? "pointer-events-none text-gray-300" : "text-emerald-700"}
            href={`/suppliers?tab=${tab}&q=${encodeURIComponent(query)}&page=${page - 1}`}
          >
            Önceki
          </Link>
          <span className="text-gray-500">Sayfa {page} / {pageCount}</span>
          <Link
            aria-disabled={page >= pageCount}
            className={page >= pageCount ? "pointer-events-none text-gray-300" : "text-emerald-700"}
            href={`/suppliers?tab=${tab}&q=${encodeURIComponent(query)}&page=${page + 1}`}
          >
            Sonraki
          </Link>
        </div>
      </section>
    </main>
  );
}
