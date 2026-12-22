import { createStaff, updateStaff } from "./actions";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    created?: string | string[];
    updated?: string | string[];
    error?: string | string[];
  }>;
};

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function StaffPage({ searchParams }: Props) {
  const owner = await requireWorkspaceRole(["OWNER"], "/staff");
  const params = await searchParams;
  const [staff, events] = await Promise.all([
    prisma.user.findMany({
      where: {
        storeId: owner.storeId,
        id: { not: owner.id },
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        createdAt: true,
      },
      orderBy: [{ active: "desc" }, { name: "asc" }],
    }),
    prisma.auditEvent.findMany({
      where: {
        storeId: owner.storeId,
        action: { startsWith: "STAFF_" },
      },
      select: {
        action: true,
        details: true,
        createdAt: true,
        actor: { select: { name: true } },
        target: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  const error = firstParam(params.error);
  const notice = firstParam(params.created)
    ? "Personel hesabı oluşturuldu."
    : firstParam(params.updated)
      ? "Personel bilgileri güncellendi."
      : "";

  return (
    <main data-ui-page="admin" className="min-w-0 tabular-nums bg-background text-foreground [overflow-wrap:anywhere] [&_input]:max-w-full [&_select]:max-w-full [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-emerald-700 mx-auto min-h-screen max-w-6xl px-4 py-5 sm:px-6 lg:px-8">
      <header className="mb-4 border-b border-border pb-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Personel
        </h1>
        <p className="mt-2 text-sm text-gray-600">
          Bu mağazaya bağlı çalışan hesaplarını ve işlem geçmişini yönetin.
        </p>
      </header>

      {notice && (
        <p
          role="status"
          className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error === "email"
            ? "Bu e-posta adresi zaten kullanılıyor."
            : error === "validation"
              ? "Bilgileri kontrol edin. Parola en az 10 karakter olmalıdır."
              : "İşlem tamamlanamadı. Personel kaydını kontrol edip tekrar deneyin."}
        </p>
      )}

      <details open={Boolean(error)} className="mb-4 rounded-xl border border-border bg-card">
        <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-semibold hover:bg-muted">
          Yeni personel hesabı
        </summary>
        <form action={createStaff} className="grid gap-3 border-t border-border p-4 sm:grid-cols-2 xl:grid-cols-4">
          <label className="grid gap-1.5 text-sm font-medium text-gray-700">
            Ad soyad
            <input
              name="name"
              required
              minLength={2}
              maxLength={100}
              className="rounded-lg border border-gray-300 px-3 py-2.5"
              autoComplete="name"
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-gray-700">
            E-posta
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              className="rounded-lg border border-gray-300 px-3 py-2.5"
              autoComplete="email"
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-gray-700">
            Geçici parola
            <input
              name="password"
              type="password"
              required
              minLength={10}
              maxLength={128}
              className="rounded-lg border border-gray-300 px-3 py-2.5"
              autoComplete="new-password"
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-gray-700">
            Rol
            <select
              name="role"
              defaultValue="CASHIER"
              className="rounded-lg border border-gray-300 bg-white px-3 py-2.5"
            >
              <option value="CASHIER">Kasiyer</option>
              <option value="MANAGER">Yönetici</option>
            </select>
          </label>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              Personel oluştur
            </button>
          </div>
        </form>
      </details>

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-5 py-4 sm:px-6">
          <h2 className="font-semibold text-gray-900">Personel hesapları <span className="ml-1 rounded-full bg-emerald-50 px-2 py-1 text-xs text-emerald-800">{staff.length}</span></h2>
        </div>
        {staff.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-gray-600">
            Henüz personel hesabı eklenmemiş.
          </p>
        ) : (
          <div className="divide-y divide-gray-100">
            {staff.map((member) => (
              <form
                key={member.id}
                action={updateStaff}
                aria-label={`${member.name} hesabı`}
                className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] hover:bg-gray-50 sm:items-center sm:px-6"
              >
                <input type="hidden" name="staffId" value={member.id} />
                <div>
                  <p className="font-medium text-gray-900">{member.name}</p>
                  <p className="text-sm text-gray-600">{member.email}</p>
                </div>
                <select
                  name="role"
                  defaultValue={member.role}
                  aria-label={`${member.name} rolü`}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="CASHIER">Kasiyer</option>
                  <option value="MANAGER">Yönetici</option>
                </select>
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    name="active"
                    aria-label={`${member.name} · Aktif`}
                    value="true"
                    defaultChecked={member.active}
                    className="size-4 accent-emerald-700"
                  />
                  Aktif
                </label>
                <button
                  type="submit"
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Kaydet
                </button>
              </form>
            ))}
          </div>
        )}
      </section>

      <section className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-5 py-4 sm:px-6">
          <h2 className="font-semibold text-gray-900">Son personel işlemleri</h2>
        </div>
        {events.length === 0 ? (
          <p className="px-5 py-8 text-sm text-gray-600">
            Personel değişikliği kaydı bulunmuyor.
          </p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {events.map((event, index) => (
              <li
                key={`${event.createdAt.toISOString()}-${index}`}
                className="flex flex-col gap-1 px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <span className="text-gray-800">
                  <strong>{event.actor.name}</strong>{" "}
                  {event.action === "STAFF_CREATED"
                    ? "personel hesabı oluşturdu:"
                    : "personel bilgilerini güncelledi:"}{" "}
                  <span className="font-medium">
                    {event.target?.name ?? event.target?.email ?? "Silinmiş hesap"}
                  </span>
                  {event.details && (
                    <span className="ml-2 text-xs text-gray-600">
                      {event.details}
                    </span>
                  )}
                </span>
                <time
                  dateTime={event.createdAt.toISOString()}
                  className="shrink-0 text-xs text-gray-600"
                >
                  {event.createdAt.toLocaleString("tr-TR")}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
