import RecoverableCashForm from "./recoverable-cash-form";
import Link from "next/link";
import { requireWorkspaceUser } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import CashCloseForm from "./close-form";
import {
  archiveExpenseCategory,
  createExpenseCategory,
  openCashSession,
  recordCashAdjustment,
  recordExpense,
  restoreExpenseCategory,
  updateExpenseCategory,
} from "./actions";

export const dynamic = "force-dynamic";

function money(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });
}

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function CashPage({ searchParams }: Props) {
  const user = await requireWorkspaceUser("/cash");
  const params = await searchParams;
  const isManager = user.role === "OWNER" || user.role === "MANAGER";
  const activeSession = await prisma.cashSession.findFirst({
    where: { storeId: user.storeId, closedAt: null },
    include: { openedBy: { select: { name: true } } },
  });
  const [categories, archivedCategories, movements, recentSessions] =
  await Promise.all([
    isManager
      ? prisma.expenseCategory.findMany({
          where: { storeId: user.storeId, active: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
    isManager
      ? prisma.expenseCategory.findMany({
          where: { storeId: user.storeId, active: false },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
    prisma.cashMovement.findMany({
      where: {
        storeId: user.storeId,
        ...(user.role === "CASHIER"
          ? activeSession
            ? { cashSessionId: activeSession.id }
            : { cashSession: { openedByUserId: user.id } }
          : {}),
      },
      include: {
        user: { select: { name: true } },
        expense: { include: { category: { select: { name: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    isManager
      ? prisma.cashSession.findMany({
          where: { storeId: user.storeId, closedAt: { not: null } },
          include: {
            openedBy: { select: { name: true } },
            closedBy: { select: { name: true } },
          },
          orderBy: { closedAt: "desc" },
          take: 20,
        })
      : Promise.resolve([]),
  ]);

  const expectedCash = activeSession
    ? activeSession.openingAmount.add(
        (
          await prisma.cashMovement.aggregate({
            where: {
              storeId: user.storeId,
              cashSessionId: activeSession.id,
              method: "CASH",
            },
            _sum: { amount: true },
          })
        )._sum.amount ?? 0,
      )
    : null;
  const errorMessages: Record<string, string> = {
    "opening-balance": "Açılış tutarı muhasebedeki kasa bakiyesiyle eşleşmiyor. Farkı kontrol edin.",
    idempotency: "Bu işlem anahtarı farklı bir kayıt için kullanılmış.",

    subscription: "Abonelik erişimi gerekiyor. Bekleyen işlem güvenli biçimde korunuyor.",
    accountingTransition: "Muhasebe geçişi sırasında finansal işlemler geçici olarak durduruldu.",
    validation: "Girilen bilgileri kontrol edin.",
    "already-open": "Bu mağazada zaten açık bir kasa oturumu var.",
    "not-open": "Kasa oturumu artık açık değil.",
    "difference-role": "Kasa farkı olan oturumu yalnızca yetkili yönetici kapatabilir.",
    "difference-note": "Kasa farkı için açıklama girin.",
    "session-required": "Önce kasa oturumu açın.",
    "duplicate-category": "Bu gider kategorisi zaten mevcut.",
    category: "Gider kategorisi bulunamadı veya arşivlenmiş.",
    notfound: "Kayıt bulunamadı.",
  };

  return (
    <main data-ui-page="business" className="min-w-0 tabular-nums bg-background text-foreground [overflow-wrap:anywhere] [&_input]:max-w-full [&_select]:max-w-full [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-emerald-700 mx-auto min-h-screen max-w-7xl space-y-4 px-4 py-5 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Kasa ve giderler</h1>
          <p className="mt-2 text-sm text-gray-600">
            Vardiya açılış/kapanışını, kasa hareketlerini ve giderleri yönetin.
          </p>
        </div>
        <nav aria-label="Kasa kısayolları" className="flex flex-wrap gap-2 text-sm font-medium">
          <a href="#cash-history" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Hareket geçmişi</a>
          {isManager && <a href="#cash-expense" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Gider kaydı</a>}
          {isManager && <Link href="/reports" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Finans raporları</Link>}
        </nav>
      </header>

      {params.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {errorMessages[first(params.error)] || "İşlem tamamlanamadı."}
        </p>
      )}
      {(params.opened || params.closed || params.category) && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          {first(params.category) === "restored"
            ? "Gider kategorisi arşivden çıkarıldı ve yeniden kullanıma açıldı."
            : first(params.category) === "archived"
              ? "Gider kategorisi arşivlendi; eski gider kayıtları korunuyor."
              : first(params.category) === "created"
                ? "Gider kategorisi oluşturuldu."
                : first(params.category) === "updated"
                  ? "Gider kategorisi güncellendi."
                  : "Kasa kaydı başarıyla güncellendi."}
        </p>
      )}

      {activeSession ? (
        <section aria-label="Aktif kasa oturumu" className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_2fr]">
          <div>
            <p className="inline-flex rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">Açık kasa</p>
            <p className="mt-1 font-semibold text-gray-900">
              {activeSession.openedAt.toLocaleString("tr-TR")} · {activeSession.openedBy.name}
            </p>
          </div>
          <div>
            <p className="text-sm text-gray-600">Beklenen nakit</p>
            <p className="mt-1 text-3xl font-semibold tracking-tight text-foreground">
              {money(expectedCash)}
            </p>
            <p className="text-xs text-gray-600">Açılış tutarı ve nakit hareketleri</p>
          </div>
          <CashCloseForm sessionId={activeSession.id} storeId={user.storeId} canApproveDifference={isManager} />
        </section>
      ) : (
        <form action={openCashSession} className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4">
          <div className="mr-auto">
            <h2 className="font-semibold">Yeni kasa oturumu</h2>
            <p className="mt-1 text-sm text-gray-600">Açılışta kasada bulunan nakit tutarını girin.</p>
          </div>
          <label className="text-sm font-medium">
            Açılış nakdi
            <input
              name="openingAmount"
              required
              inputMode="decimal"
              placeholder="0,00"
              className="mt-1 block w-44 rounded-lg border px-3 py-2.5"
            />
          </label>
          <button className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white">
            Kasayı aç
          </button>
        </form>
      )}

      {isManager && (
        <section className="grid gap-3 xl:grid-cols-3">
          <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="font-semibold">Gider kategorisi</h2>
            <form action={createExpenseCategory} className="flex gap-2">
              <input
                name="name"
                required
                minLength={2}
                maxLength={80}
                aria-label="Yeni gider kategorisi" placeholder="Örn. Kira"
                className="min-w-0 flex-1 rounded-lg border px-3 py-2.5"
              />
              <button className="rounded-lg border border-emerald-700 px-4 py-2.5 text-sm font-semibold text-emerald-800">
                Ekle
              </button>
            </form>
            <ul className="space-y-2 border-t pt-3 empty:hidden">
              {categories.map((category) => (
                <li key={category.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1 text-sm">
                  <form action={updateExpenseCategory} className="flex gap-2">
                    <input type="hidden" name="categoryId" value={category.id} />
                    <input
                      name="name"
                      required
                      minLength={2}
                      maxLength={80}
                      aria-label={`Kategori adı: ${category.name}`} defaultValue={category.name}
                      className="min-w-0 flex-1 rounded-lg border px-2 py-1.5"
                    />
                    <button className="min-h-10 px-2 text-sm font-medium text-emerald-700 hover:underline">Kaydet</button>
                  </form>
                  <form action={archiveExpenseCategory}>
                    <input type="hidden" name="categoryId" value={category.id} />
                    <button className="min-h-10 px-2 text-sm text-red-700 hover:underline">Arşivle</button>
                  </form>
                </li>
              ))}
            </ul>
          </div>

          <RecoverableCashForm key={JSON.stringify([user.storeId, user.id, "expense"])}
            scope={{ storeId: user.storeId, userId: user.id, kind: "expense", sessionId: activeSession?.id ?? null }}
            action={recordExpense}>
            <h2 id="cash-expense" className="scroll-mt-24 font-semibold">Gider kaydı</h2>
            <Link href="/cash/plan" className="block text-sm underline">Aylık bütçe, hedefler ve gider geçmişi</Link>
            <label className="block text-sm">
              Kategori
              <select name="categoryId" required className="mt-1 w-full rounded-lg border px-3 py-2.5">
                <option value="">Kategori seçin</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>{category.name}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              Tutar
              <input name="amount" required inputMode="decimal" placeholder="0,00" className="mt-1 w-full rounded-lg border px-3 py-2.5" />
            </label>
            <label className="block text-sm">
              Ödeme
              <select name="method" className="mt-1 w-full rounded-lg border px-3 py-2.5">
                <option value="CASH">Nakit</option>
                <option value="BANK_TRANSFER">Banka transferi</option>
                <option value="DEBIT_CARD">Banka kartı</option>
                <option value="CREDIT_CARD">Kredi kartı</option>
              </select>
            </label>
            <input name="note" maxLength={300} aria-label="Gider açıklaması (isteğe bağlı)" placeholder="Açıklama" className="w-full rounded-lg border px-3 py-2.5" />
            {categories.length === 0 && <p className="text-sm text-gray-600">Gider kaydetmek için önce bir kategori ekleyin.</p>}
            <button disabled={categories.length === 0} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-gray-600 enabled:hover:brightness-90">
              Gideri kaydet
            </button>
          </RecoverableCashForm>

          <RecoverableCashForm key={JSON.stringify([user.storeId, user.id, "movement"])}
            scope={{ storeId: user.storeId, userId: user.id, kind: "movement", sessionId: activeSession?.id ?? null }}
            action={recordCashAdjustment}>
            <h2 className="font-semibold">Nakit hareketi</h2>
            <label className="block text-sm">
              İşlem
              <select name="operation" required className="mt-1 w-full rounded-lg border px-3 py-2.5">
                <option value="">İşlem türünü seçin</option>
                <option value="BANK_IN">Bankadan kasaya para</option>
                <option value="BANK_OUT">Kasadan bankaya para</option>
                <option value="OWNER_LOAN">Ortaktan borç alma</option>
                <option value="OWNER_REPAYMENT">Ortağa borç ödeme</option>
                <option value="OWNER_ADVANCE">Ortağa borç verme</option>
                <option value="OWNER_COLLECTION">Ortaktan alacak tahsilatı</option>
              </select>
            </label>
            <label className="block text-sm">
              Tutar
              <input name="amount" required inputMode="decimal" placeholder="0,00" className="mt-1 w-full rounded-lg border px-3 py-2.5" />
            </label>
            <label className="block text-sm">
              Açıklama
              <input name="note" required minLength={3} maxLength={300} className="mt-1 w-full rounded-lg border px-3 py-2.5" />
            </label>
            {!activeSession && <p className="text-sm text-gray-600">Nakit hareketi kaydetmek için önce kasayı açın.</p>}
            <button disabled={!activeSession} className="rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-gray-600 enabled:hover:brightness-90">
              Hareketi kaydet
            </button>
          </RecoverableCashForm>
        </section>
      )}

      {isManager && (
        <section className="rounded-xl border border-gray-200 bg-white p-4">
          <div className="border-b border-gray-100 pb-4">
            <h2 className="font-semibold">Arşivlenen gider kategorileri</h2>
            <p className="mt-1 text-sm text-gray-600">
              Arşivleme kategoriyi yeni giderlerde gizler; eski gider ve kasa kayıtları değişmez.
              İstediğinizde tekrar kullanıma açabilirsiniz.
            </p>
          </div>
          {archivedCategories.length === 0 ? (
            <p className="pt-4 text-sm text-gray-600">Arşivlenmiş kategori yok.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {archivedCategories.map((category) => (
                <li
                  key={category.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <span className="text-sm font-medium">{category.name}</span>
                  <form action={restoreExpenseCategory}>
                    <input type="hidden" name="categoryId" value={category.id} />
                    <button className="rounded-lg border border-emerald-200 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">
                      Arşivden çıkar
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section id="cash-history" aria-labelledby="cash-history-title" className="scroll-mt-24 overflow-hidden rounded-xl border border-border bg-card">
        <div className="border-b border-gray-100 p-4">
          <h2 id="cash-history-title" className="font-semibold">Kasa hareket geçmişi</h2>
          <p className="mt-1 text-sm text-gray-600">Finansal kayıtlar saklanır; silinemez.</p>
        </div>
        {movements.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-600">Henüz hareket yok.</p>
        ) : (
          <div role="region" aria-label="Kasa hareket geçmişi" tabIndex={0} className="overflow-x-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700">
            <table className="[&_.text-right]:whitespace-nowrap w-full min-w-[750px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th scope="col" className="px-3 py-2.5">Tarih</th>
                  <th scope="col" className="px-3 py-2.5">İşlem</th>
                  <th scope="col" className="px-3 py-2.5">Açıklama</th>
                  <th scope="col" className="px-3 py-2.5">Yöntem</th>
                  <th scope="col" className="px-3 py-2.5">Kullanıcı</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Tutar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {movements.map((movement) => (
                  <tr key={movement.id}>
                    <td className="whitespace-nowrap px-5 py-4">{movement.createdAt.toLocaleString("tr-TR")}</td>
                    <td className="px-5 py-4">{movement.type.replaceAll("_", " ")}</td>
                    <td className="px-5 py-4">
                      {movement.expense?.category.name || movement.note || "—"}
                    </td>
                    <td className="px-5 py-4">
                      {movement.method === "CASH" ? "Nakit" : movement.method === "CARD" ? "Kart" : "—"}
                    </td>
                    <td className="px-5 py-4">{movement.user?.name || "—"}</td>
                    <td className={`px-5 py-4 text-right font-semibold tabular-nums ${movement.amount.lessThan(0) ? "text-red-700" : "text-emerald-700"}`}>
                      {money(movement.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isManager && recentSessions.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 p-4"><h2 className="font-semibold">Kapanan kasa oturumları</h2></div>
          <div role="region" aria-label="Kapanan kasa oturumları" tabIndex={0} className="overflow-x-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700">
            <table className="[&_.text-right]:whitespace-nowrap w-full min-w-[700px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th scope="col" className="px-3 py-2.5">Açıldı</th>
                  <th scope="col" className="px-3 py-2.5">Kapandı</th>
                  <th scope="col" className="px-3 py-2.5">Açan</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Beklenen</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Sayılan</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Fark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {recentSessions.map((session) => (
                  <tr key={session.id}>
                    <td className="px-5 py-4">{session.openedAt.toLocaleString("tr-TR")}</td>
                    <td className="px-5 py-4">{session.closedAt?.toLocaleString("tr-TR")}</td>
                    <td className="px-5 py-4">{session.openedBy.name}</td>
                    <td className="px-5 py-4 text-right">{session.expectedAmount ? money(session.expectedAmount) : "—"}</td>
                    <td className="px-5 py-4 text-right">{session.countedAmount ? money(session.countedAmount) : "—"}</td>
                    <td className="px-5 py-4 text-right">{session.difference ? money(session.difference) : money(0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
