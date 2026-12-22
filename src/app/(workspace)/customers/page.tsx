import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { createCustomer } from "./actions";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;

type Props = {
  searchParams: Promise<{
    q?: string | string[];
    page?: string | string[];
    error?: string | string[];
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

export default async function CustomersPage({ searchParams }: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/customers");
  const params = await searchParams;
  const query = param(params.q).trim().slice(0, 100);
  const requestedPage = Number.parseInt(param(params.page), 10);
  const page = Number.isFinite(requestedPage)
    ? Math.max(1, requestedPage)
    : 1;
  const where = {
    storeId: user.storeId,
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
  const [customers, count] = await Promise.all([
    prisma.customer.findMany({
      where,
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        active: true,
        balance: true,
      },
      orderBy: { name: "asc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.customer.count({ where }),
  ]);
  const pageCount = Math.max(1, Math.ceil(count / PAGE_SIZE));

  return (
    <main data-ui-page="business" className="mx-auto min-h-screen max-w-6xl min-w-0 space-y-4 bg-background px-3 py-5 text-foreground [overflow-wrap:anywhere] [&_input]:min-w-0 [&_select]:min-w-0 [&_input]:max-w-full [&_select]:max-w-full sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Müşteri hesapları</h1>
          <p className="mt-1 text-sm text-muted-foreground">Veresiye bakiyelerini ve hesap ekstrelerini inceleyin.</p>
        </div>
        <a href="#customer-directory" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">Hesaplara git</a>
      </header>

      {params.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {param(params.error) === "validation"
            ? "Müşteri bilgilerini kontrol edin."
            : "İşlem tamamlanamadı."}
        </p>
      )}

      <details open={Boolean(params.error)} className="rounded-xl border border-border bg-card">
        <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-semibold hover:bg-muted">Müşteri ekle</summary>
        <form action={createCustomer} className="grid items-end gap-3 border-t border-border p-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block min-w-0 text-sm font-medium">
            Ad soyad
            <input
              name="name"
              required
              minLength={2}
              maxLength={100}
              aria-label="Müşteri adı"
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block min-w-0 text-sm font-medium">
            Telefon <span className="text-xs font-normal text-gray-500">(isteğe bağlı)</span>
            <input
              name="phone" type="tel"
              maxLength={30}
              aria-label="Telefon"
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block min-w-0 text-sm font-medium">
            E-posta <span className="text-xs font-normal text-gray-500">(isteğe bağlı)</span>
            <input
              name="email"
              type="email"
              maxLength={254}
              aria-label="E-posta"
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
            />
          </label>
          <button className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
            Müşteriyi kaydet
          </button>
        </form>
      </details>

      <section id="customer-directory" aria-label="Müşteri dizini" className="scroll-mt-24 overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-semibold text-gray-900">{count} müşteri</h2>
          <form action="/customers" method="GET" role="search" className="flex gap-2">
            <input
              name="q"
              defaultValue={query}
              type="search" aria-label="Müşteri ara" placeholder="Ad, telefon veya e-posta ara"
              className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            <button className="rounded-lg border px-3 py-2 text-sm font-medium">
              Ara
            </button>
            {query && <Link className="inline-flex items-center text-sm font-medium underline" href="/customers">Temizle</Link>}
          </form>
        </div>
        {customers.length === 0 ? (
          <p className="p-10 text-center text-sm text-gray-500">
            Müşteri bulunamadı.
          </p>
        ) : (
          <div role="region" aria-label="Müşteri hesapları" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700">
            <table className="w-full max-md:block max-md:[&_tbody]:block max-md:[&_thead]:sr-only max-md:[&_td]:p-1 text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-700">
                <tr>
                  <th scope="col" className="px-3 py-3">Müşteri</th>
                  <th scope="col" className="px-3 py-3">İletişim</th>
                  <th scope="col" className="px-3 py-3 text-right">Bakiye</th>
                  <th scope="col" className="px-3 py-3">Durum</th>
                  <th scope="col" className="px-3 py-3">Hesap</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {customers.map((customer) => (
                  <tr key={customer.id} className="hover:bg-emerald-50/50 focus-within:bg-emerald-50 max-md:grid max-md:grid-cols-2 max-md:items-center max-md:p-2 max-md:[&>td]:px-2 max-md:[&>td]:py-1 max-md:[&>td:nth-child(4)]:text-right max-md:[&>td:nth-child(2)]:col-start-1 max-md:[&>td:nth-child(3)]:col-start-2 max-md:[&>td:nth-child(3)]:row-start-1">
                    <td className="px-3 py-3 font-medium text-gray-900">
                      <Link href={`/customers/${customer.id}`} className="inline-flex min-h-10 items-center font-semibold text-emerald-800 underline-offset-4 hover:underline">{customer.name}</Link>
                    </td>
                    <td className="px-3 py-3 text-gray-600">
                      {customer.phone || customer.email || "—"}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">
                      <span className="block text-xs font-medium text-gray-600">{customer.balance.lt(0) ? "Müşteri alacağı" : "Müşteri borcu"}</span>
                      {money(customer.balance.abs())}
                    </td>
                    <td className="px-3 py-3">
                      <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-medium">{customer.active ? "Aktif" : "Arşivlendi"}</span>
                    </td>
                    <td className="px-3 py-3">
                      <Link
                        href={`/customers/${customer.id}`}
                        aria-label={`Ekstre: ${customer.name}`} className="inline-flex min-h-10 items-center rounded-lg bg-emerald-50 px-3 font-semibold text-emerald-800 hover:underline"
                      >
                        Ekstre
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-gray-100 px-3 py-3 text-sm">
          {page <= 1 ? <span aria-disabled="true" className="text-gray-500">Önceki</span> : <Link className="inline-flex min-h-10 items-center font-medium text-emerald-700 hover:underline" href={`/customers?q=${encodeURIComponent(query)}&page=${page - 1}`}>Önceki</Link>}
          <span className="text-gray-500">
            Sayfa {page} / {pageCount}
          </span>
          {page >= pageCount ? <span aria-disabled="true" className="text-gray-500">Sonraki</span> : <Link className="inline-flex min-h-10 items-center font-medium text-emerald-700 hover:underline" href={`/customers?q=${encodeURIComponent(query)}&page=${page + 1}`}>Sonraki</Link>}
        </div>
      </section>
    </main>
  );
}
