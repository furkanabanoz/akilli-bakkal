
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
    <main data-ui-page="business" className="mx-auto min-h-screen max-w-6xl min-w-0 space-y-4 bg-background px-3 py-5 text-foreground [overflow-wrap:anywhere] [&_input]:min-w-0 [&_select]:min-w-0 [&_input]:max-w-full [&_select]:max-w-full sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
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
            : param(params.error) === "open-balance"
              ? "Tedarikçinin açık cari bakiyesi varken arşivlenemez. Borç veya alacağı önce kapatın."
              : param(params.error) === "open-orders"
                ? "Taslak, onaylı veya kısmi teslim alınmış satın alma siparişleri varken tedarikçi arşivlenemez."
                : "İşlem tamamlanamadı. Bilgileri kontrol edin."}
        </p>
      )}

      {params.archived && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Tedarikçi arşivlendi.</p>}
      {params.restored && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Tedarikçi geri yüklendi.</p>}
      {params.deleted && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Tedarikçi kalıcı olarak silindi.</p>}
      {params.created && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Tedarikçi oluşturuldu.</p>}

      {tab === "active" && (
        <details open={Boolean(params.error)} className="rounded-xl border border-border bg-card">
          <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-semibold hover:bg-muted">Tedarikçi ekle</summary>
          <form action={createSupplier} className="grid items-end gap-3 border-t border-border p-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block min-w-0 text-sm font-medium">
              Tedarikçi adı
              <input name="name" required minLength={2} maxLength={100} aria-label="Tedarikçi adı" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
            </label>
            <label className="block min-w-0 text-sm font-medium">
              Telefon <span className="text-xs font-normal text-gray-500">(isteğe bağlı)</span>
              <input name="phone" type="tel" maxLength={30} aria-label="Telefon" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
            </label>
            <label className="block min-w-0 text-sm font-medium">
              E-posta <span className="text-xs font-normal text-gray-500">(isteğe bağlı)</span>
              <input name="email" type="email" maxLength={254} aria-label="E-posta" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
            </label>
            <button className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
              Tedarikçiyi kaydet
            </button>
          </form>
        </details>
      )}

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 p-4">
          <Link
            href="/suppliers?tab=active" aria-current={tab === "active" ? "page" : undefined}
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "active" ? "bg-emerald-700 text-white" : "bg-gray-100 text-gray-700"}`}
          >
            Aktif tedarikçiler
          </Link>
          <Link
            href="/suppliers?tab=archived" aria-current={tab === "archived" ? "page" : undefined}
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "archived" ? "bg-emerald-700 text-white" : "bg-gray-100 text-gray-700"}`}
          >
            Arşivlenenler
          </Link>
        </div>

        <div className="flex flex-col gap-3 border-b border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-semibold text-gray-900">
            {count} {tab === "active" ? "aktif tedarikçi" : "arşivlenmiş tedarikçi"}
          </h2>
          <form action="/suppliers" method="GET" role="search" className="flex gap-2">
            <input type="hidden" name="tab" value={tab} />
            <input name="q" defaultValue={query} type="search" aria-label="Tedarikçi ara" placeholder="Ad, telefon veya e-posta ara" className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            <button className="rounded-lg border px-3 py-2 text-sm font-medium">Ara</button>
            {query && <Link className="inline-flex items-center text-sm font-medium underline" href={`/suppliers?tab=${tab}`}>Temizle</Link>}
          </form>
        </div>

        {suppliers.length === 0 ? (
          <p className="p-10 text-center text-sm text-gray-500">
            {tab === "active" ? "Aktif tedarikçi bulunamadı." : "Arşivlenmiş tedarikçi bulunamadı."}
          </p>
        ) : (
          <div role="region" aria-label="Tedarikçi hesapları" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700">
            <table className="w-full max-md:block max-md:[&_tbody]:block max-md:[&_thead]:sr-only max-md:[&_td]:p-1 text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-700">
                <tr>
                  <th scope="col" className="px-3 py-3">Tedarikçi</th>
                  <th scope="col" className="px-3 py-3">Telefon</th>
                  <th scope="col" className="px-3 py-3 text-right">Bakiye</th>
                  <th scope="col" className="px-3 py-3">Hesap</th>
                  {tab === "archived" && <th scope="col" className="px-3 py-3">İşlemler</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {suppliers.map((supplier) => {
                  const hasHistory =
                    supplier.purchases.length > 0 ||
                    supplier.ledgerEntries.length > 0;

                  return (
                    <tr key={supplier.id} className="hover:bg-emerald-50/50 focus-within:bg-emerald-50 max-md:grid max-md:grid-cols-2 max-md:items-center max-md:p-2 max-md:[&>td]:px-2 max-md:[&>td]:py-1 max-md:[&>td:nth-child(4)]:text-right max-md:[&>td:nth-child(2)]:col-start-1 max-md:[&>td:nth-child(3)]:col-start-2 max-md:[&>td:nth-child(3)]:row-start-1">
                      <td className="px-3 py-3 font-medium text-gray-900"><Link href={`/suppliers/${supplier.id}`} className="inline-flex min-h-10 items-center font-semibold text-emerald-800 underline-offset-4 hover:underline">{supplier.name}</Link></td>
                      <td className="px-3 py-3 text-gray-600">{supplier.phone || "—"}</td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums"><span className="block text-xs font-medium text-gray-600">{supplier.balance.lt(0) ? "Alacağımız" : "Borcumuz"}</span>
                      {money(supplier.balance.abs())}</td>
                      <td className="px-3 py-3">
                        <Link href={`/suppliers/${supplier.id}`} aria-label={`Ekstre: ${supplier.name}`} className="inline-flex min-h-10 items-center rounded-lg bg-emerald-50 px-3 font-semibold text-emerald-800 hover:underline">Ekstre</Link>
                      </td>
                      {tab === "archived" && (
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center gap-3">
                            <form action={restoreSupplier}>
                              <input type="hidden" name="supplierId" value={supplier.id} />
                              <button className="min-h-10 px-2 font-semibold text-emerald-700 hover:underline">Geri yükle</button>
                            </form>
                            {!hasHistory && (
                              <form action={deleteArchivedSupplier}>
                                <input type="hidden" name="supplierId" value={supplier.id} />
                                <button className="min-h-10 px-2 font-semibold text-red-700 hover:underline">Kalıcı sil</button>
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

        <div className="flex items-center justify-between border-t border-gray-100 px-3 py-3 text-sm">
          {page <= 1 ? <span aria-disabled="true" className="text-gray-500">Önceki</span> : <Link className="inline-flex min-h-10 items-center font-medium text-emerald-700 hover:underline" href={`/suppliers?tab=${tab}&q=${encodeURIComponent(query)}&page=${page - 1}`}>Önceki</Link>}
          <span className="text-gray-500">Sayfa {page} / {pageCount}</span>
          {page >= pageCount ? <span aria-disabled="true" className="text-gray-500">Sonraki</span> : <Link className="inline-flex min-h-10 items-center font-medium text-emerald-700 hover:underline" href={`/suppliers?tab=${tab}&q=${encodeURIComponent(query)}&page=${page + 1}`}>Sonraki</Link>}
        </div>
      </section>
    </main>
  );
}
