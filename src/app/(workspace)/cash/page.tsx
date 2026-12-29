import RecoverableCashForm from "./recoverable-cash-form";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, ChevronDown, Search, Wallet } from "lucide-react";
import type { CashMovementType, PaymentMethod, Prisma } from "@/generated/prisma/client";
import { istanbulDayBounds, parseCalendarDay } from "@/lib/smart-assistant/time";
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
const PAGE_SIZE = 25;

const movementLabels: Record<CashMovementType, string> = {
  SALE: "Satış", RETURN: "Satış iadesi", CUSTOMER_PAYMENT: "Müşteri tahsilatı",
  SUPPLIER_PAYMENT: "Tedarikçi ödemesi", PURCHASE: "Alış faturası",
  EXPENSE: "Gider", MANUAL_IN: "Manuel para girişi", MANUAL_OUT: "Manuel para çıkışı",
};
const methodLabels: Record<PaymentMethod, string> = {
  CASH: "Nakit", CARD: "Kart", CREDIT: "Veresiye", MIXED: "Karma",
};

function dateTime(value: Date) {
  return value.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" });
}

function calendarDate(value: string) {
  return value >= "1900-01-01" && value <= "9999-12-30" && parseCalendarDay(value) ? value : "";
}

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
  const q = first(params.q).trim().slice(0, 100);
  const typeValue = first(params.type);
  const type = Object.hasOwn(movementLabels, typeValue) ? typeValue as CashMovementType : "";
  const methodValue = first(params.method);
  const method = Object.hasOwn(methodLabels, methodValue) ? methodValue as PaymentMethod : methodValue === "UNKNOWN" ? "UNKNOWN" : "";
  const direction = ["in", "out"].includes(first(params.direction)) ? first(params.direction) : "";
  const from = calendarDate(first(params.from));
  const to = calendarDate(first(params.to));
  const invalidRange = Boolean(from && to && from > to);
  const sessionFilter = isManager ? first(params.session).trim().slice(0, 200) : "";
  const dateRange = !invalidRange && (from || to) ? {
    ...(from ? { gte: istanbulDayBounds(from).from } : {}),
    ...(to ? { lt: istanbulDayBounds(to).to } : {}),
  } : null;
  const where: Prisma.CashMovementWhereInput = {
    storeId: user.storeId,
    AND: [
      ...(user.role === "CASHIER" ? [activeSession
        ? { cashSessionId: activeSession.id }
        : { cashSession: { openedByUserId: user.id } }] : []),
      ...(sessionFilter ? [{ cashSessionId: sessionFilter }] : []),
      ...(type ? [{ type }] : []),
      ...(method ? [{ method: method === "UNKNOWN" ? null : method }] : []),
      ...(direction ? [{ amount: direction === "in" ? { gt: 0 } : { lt: 0 } }] : []),
      ...(dateRange ? [{ createdAt: dateRange }] : []),
      ...(q ? [{ OR: [
        { note: { contains: q, mode: "insensitive" as const } },
        { user: { name: { contains: q, mode: "insensitive" as const } } },
        { expense: { category: { name: { contains: q, mode: "insensitive" as const } } } },
      ] }] : []),
    ],
  };
  const advancedActive = Boolean(method || direction || from || to || sessionFilter);
  const filterActive = Boolean(q || type || advancedActive);
  function historyHref(nextPage = 1, session?: string, clear = false) {
    const query = new URLSearchParams();
    if (!clear) {
      for (const [key, value] of Object.entries({ q, type, method, direction, from, to, session: session ?? sessionFilter })) {
        if (value) query.set(key, value);
      }
      if (nextPage > 1) query.set("page", String(nextPage));
    } else if (session) {
      query.set("session", session);
    }
    return `/cash${query.size ? "?" + query.toString() : ""}#cash-history`;
  }

  const [categories, archivedCategories, count, recentSessions, cashTotals] = await Promise.all([
    isManager ? prisma.expenseCategory.findMany({
      where: { storeId: user.storeId, active: true },
      orderBy: { name: "asc" },
    }) : Promise.resolve([]),
    isManager ? prisma.expenseCategory.findMany({
      where: { storeId: user.storeId, active: false },
      orderBy: { name: "asc" },
    }) : Promise.resolve([]),
    prisma.cashMovement.count({ where }),
    isManager ? prisma.cashSession.findMany({
      where: { storeId: user.storeId, closedAt: { not: null } },
      include: {
        openedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
      },
      orderBy: [{ closedAt: "desc" }, { id: "desc" }],
      take: 20,
    }) : Promise.resolve([]),
    // Both signs are read from one snapshot. Card/other methods are not physical cash.
    activeSession ? prisma.$queryRaw<{ incoming: Prisma.Decimal; outgoing: Prisma.Decimal }[]>`
      SELECT COALESCE(SUM(amount) FILTER (WHERE amount > 0), 0) AS incoming,
             COALESCE(SUM(amount) FILTER (WHERE amount < 0), 0) AS outgoing
      FROM "CashMovement"
      WHERE "storeId" = ${user.storeId} AND "cashSessionId" = ${activeSession.id}
        AND method = 'CASH'
    ` : Promise.resolve([]),
  ]);
  const pageCount = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const requestedPage = Number.parseInt(first(params.page), 10);
  const page = Number.isFinite(requestedPage) ? Math.min(pageCount, Math.max(1, requestedPage)) : 1;
  const movements = await prisma.cashMovement.findMany({
    where,
    include: {
      user: { select: { name: true } },
      expense: { include: { category: { select: { name: true } } } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  const expectedCash = activeSession
    ? activeSession.openingAmount.add(cashTotals[0]?.incoming ?? 0).add(cashTotals[0]?.outgoing ?? 0)
    : null;
  const sessions = [
    ...(activeSession ? [{ id: activeSession.id, label: "Açık kasa oturumu" }] : []),
    ...recentSessions.map(session => ({ id: session.id, label: `${dateTime(session.openedAt)} · ${session.openedBy.name}` })),
  ];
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
          {isManager && <a href="#cash-adjustment" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Para giriş / çıkışı</a>}
          {isManager && <Link href="/cash/plan" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Gider planı</Link>}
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
        <section aria-label="Aktif kasa oturumu" className="grid gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">Kasa açık</span>
                <p className="mt-2 text-sm text-muted-foreground">Açılış: {dateTime(activeSession.openedAt)} · {activeSession.openedBy.name}</p>
              </div>
              {isManager && <Link href={historyHref(1, activeSession.id, true)} className="inline-flex min-h-10 items-center text-sm font-medium underline">Bu vardiyanın hareketleri</Link>}
            </div>
            <div className="rounded-xl border border-emerald-600/30 bg-emerald-50/60 p-4 text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-100">
              <div className="flex items-center gap-2 text-sm font-medium"><Wallet size={18} aria-hidden="true" /> Beklenen nakit</div>
              <p className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{money(expectedCash)}</p>
              <p className="mt-1 text-xs">Yalnızca fiziki kasa. Kart ve banka bakiyeleri dahil değildir.</p>
            </div>
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-sm">
              <div className="rounded-lg border border-border p-3"><dt className="text-xs text-muted-foreground">Açılış nakdi</dt><dd className="mt-1 font-semibold">{money(activeSession.openingAmount)}</dd></div>
              <div className="rounded-lg border border-border p-3"><dt className="flex items-center gap-1 text-xs text-muted-foreground"><ArrowDownLeft size={14} aria-hidden="true" className="text-emerald-700" /> Nakit giriş</dt><dd className="mt-1 font-semibold text-emerald-700 dark:text-emerald-400">{money(cashTotals[0]?.incoming ?? 0)}</dd></div>
              <div className="rounded-lg border border-border p-3"><dt className="flex items-center gap-1 text-xs text-muted-foreground"><ArrowUpRight size={14} aria-hidden="true" className="text-red-700" /> Nakit çıkış</dt><dd className="mt-1 font-semibold text-red-700 dark:text-red-400">{money(cashTotals[0]?.outgoing.abs() ?? 0)}</dd></div>
            </dl>
          </div>
          <div className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <h2 className="font-semibold">Kasa sayımı ve kapanış</h2>
            <p className="text-sm text-muted-foreground">Kasadaki nakdi sayın ve gerçek tutarı girin.</p>
            <CashCloseForm sessionId={activeSession.id} storeId={user.storeId} canApproveDifference={isManager} expectedAmount={expectedCash?.toFixed(2)} />
          </div>
        </section>
      ) : (
        <form action={openCashSession} className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
          <div className="mr-auto min-w-0">
            <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">Kasa kapalı</span>
            <h2 className="mt-2 font-semibold">Yeni kasa oturumu</h2>
            <p className="mt-1 text-sm text-muted-foreground">Kasadaki gerçek açılış nakdini girin.</p>
          </div>
          <label className="text-sm font-medium">Açılış nakdi
            <input name="openingAmount" required inputMode="decimal" placeholder="0,00" className="mt-1 block min-h-11 w-44 rounded-lg border border-border bg-background px-3" />
          </label>
          <button className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800">Kasayı aç</button>
        </form>
      )}

      {isManager && (
        <section aria-label="Günlük kasa işlemleri" className="grid gap-3 md:grid-cols-2">
          <RecoverableCashForm key={JSON.stringify([user.storeId, user.id, "expense"])}
            scope={{ storeId: user.storeId, userId: user.id, kind: "expense", sessionId: activeSession?.id ?? null }}
            action={recordExpense}>
            <h2 id="cash-expense" className="scroll-mt-24 font-semibold">Gider kaydı</h2>
            <p className="text-sm text-muted-foreground">Kira, elektrik, malzeme ve diğer işletme giderleri.</p>
            <Link href="/cash/plan" className="block text-sm underline">Bütçe ve tüm ödeme yöntemlerindeki gider geçmişi</Link>
            <label className="block text-sm">
              Kategori
              <select name="categoryId" required className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2.5">
                <option value="">Kategori seçin</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>{category.name}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              Tutar
              <input name="amount" required inputMode="decimal" placeholder="0,00" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2.5" />
            </label>
            <label className="block text-sm">
              Ödeme
              <select name="method" required defaultValue={activeSession ? "CASH" : ""} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2.5">
                <option value="" disabled>Ödeme yöntemi seçin</option>
                <option value="CASH" disabled={!activeSession}>Nakit</option>
                <option value="BANK_TRANSFER">Banka transferi</option>
                <option value="DEBIT_CARD">Banka kartı</option>
                <option value="CREDIT_CARD">Kredi kartı</option>
              </select>
            </label>
            {!activeSession && <p className="text-xs text-muted-foreground">Nakit gider için kasa açık olmalıdır; banka ve kart giderlerini yine kaydedebilirsiniz.</p>}
            <input name="note" maxLength={300} aria-label="Gider açıklaması (isteğe bağlı)" placeholder="Açıklama" className="min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2.5" />
            {categories.length === 0 && <p className="text-sm text-gray-600">Gider kaydetmek için önce <a href="#expense-categories" className="font-medium underline">kategori ekleyin</a>.</p>}
            <button disabled={categories.length === 0} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-gray-600 enabled:hover:brightness-90">
              Gideri kaydet
            </button>
          </RecoverableCashForm>

          <RecoverableCashForm key={JSON.stringify([user.storeId, user.id, "movement"])}
            scope={{ storeId: user.storeId, userId: user.id, kind: "movement", sessionId: activeSession?.id ?? null }}
            action={recordCashAdjustment}>
            <h2 id="cash-adjustment" className="scroll-mt-24 font-semibold">Nakit giriş / çıkışı</h2>
            <p className="text-sm text-muted-foreground">Banka ve ortak hesabı ile kasa arasındaki transferler.</p>
            <label className="block text-sm">
              İşlem
              <select name="operation" required className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2.5">
                <option value="">İşlem türünü seçin</option>
                <optgroup label="Nakit giriş">
                  <option value="BANK_IN">Bankadan kasaya para</option>
                  <option value="OWNER_LOAN">Ortaktan borç alma</option>
                  <option value="OWNER_COLLECTION">Ortaktan alacak tahsilatı</option>
                </optgroup>
                <optgroup label="Nakit çıkış">
                  <option value="BANK_OUT">Kasadan bankaya para</option>
                  <option value="OWNER_REPAYMENT">Ortağa borç ödeme</option>
                  <option value="OWNER_ADVANCE">Ortağa borç verme</option>
                </optgroup>
              </select>
            </label>
            <label className="block text-sm">
              Tutar
              <input name="amount" required inputMode="decimal" placeholder="0,00" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2.5" />
            </label>
            <label className="block text-sm">
              Açıklama
              <input name="note" required minLength={3} maxLength={300} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2.5" />
            </label>
            {!activeSession && <p className="text-sm text-gray-600">Nakit hareketi kaydetmek için önce kasayı açın.</p>}
            <button disabled={!activeSession} className="rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-gray-600 enabled:hover:brightness-90">
              Hareketi kaydet
            </button>
          </RecoverableCashForm>
        </section>
      )}

      {isManager && (
        <details id="expense-categories" open={categories.length === 0 || Boolean(params.category) || undefined} className="group scroll-mt-24 rounded-xl border border-border bg-card">
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded-xl p-4 hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
            <span className="font-semibold">Gider kategorilerini yönet <span className="ml-1 text-xs font-normal text-muted-foreground">{categories.length} aktif · {archivedCategories.length} arşiv</span></span>
            <ChevronDown size={18} aria-hidden="true" className="transition-transform group-open:rotate-180" />
          </summary>
          <div className="grid gap-4 border-t border-border p-4 lg:grid-cols-2">
            <div className="space-y-3">
            <h3 className="text-sm font-semibold">Aktif kategoriler ({categories.length})</h3>
            <form action={createExpenseCategory} className="flex gap-2">
              <input
                name="name"
                required
                minLength={2}
                maxLength={80}
                aria-label="Yeni gider kategorisi" placeholder="Örn. Kira"
                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2.5"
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
                      className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2 py-1.5"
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
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">Arşivlenen gider kategorileri ({archivedCategories.length})</h3>
              <p className="text-xs text-muted-foreground">Arşivlenen kategoriler yeni giderlerde gizlenir; eski kayıtlar korunur.</p>
              {archivedCategories.length === 0 ? <p className="text-sm text-muted-foreground">Arşivlenmiş kategori yok.</p> :
                <ul className="divide-y divide-border">
                  {archivedCategories.map(category => <li key={category.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="text-sm font-medium">{category.name}</span>
                    <form action={restoreExpenseCategory}>
                      <input type="hidden" name="categoryId" value={category.id} />
                      <button className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">Arşivden çıkar</button>
                    </form>
                  </li>)}
                </ul>}
            </div>
          </div>
        </details>
      )}

      <section id="cash-history" aria-labelledby="cash-history-title" className="scroll-mt-24 space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="cash-history-title" className="text-lg font-semibold">Kasa hareket geçmişi <span className="font-normal text-muted-foreground">({count})</span></h2>
            <p className="mt-1 text-sm text-muted-foreground">{isManager ? "Kasa oturumlarındaki tüm kayıtlar." : activeSession ? "Açık kasa oturumundaki hareketler." : "Açtığınız kasa oturumlarındaki hareketler."} Finansal kayıtlar silinemez.</p>
          </div>
          {isManager && <Link href="/cash/plan" className="inline-flex min-h-10 items-center text-sm font-medium underline">Gider geçmişi</Link>}
        </div>
        <form action="/cash#cash-history" method="get" aria-label="Kasa hareketlerini filtrele" className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,190px)_auto] sm:items-end">
            <label className="min-w-0 text-sm font-medium">Açıklama, kategori veya kullanıcı
              <input type="search" name="q" maxLength={100} defaultValue={q} placeholder="Örn. kira, elektrik, Ahmet" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3" />
            </label>
            <label className="min-w-0 text-sm font-medium">İşlem türü
              <select name="type" defaultValue={type} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-2">
                <option value="">Tümü</option>
                {Object.entries(movementLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800"><Search size={16} aria-hidden="true" /> Ara</button>
          </div>
          <details open={advancedActive || undefined} className="group/filter">
            <summary className="w-fit cursor-pointer text-sm font-medium hover:underline">Tarih, ödeme yöntemi ve oturum filtreleri</summary>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <label className="min-w-0 text-sm font-medium">Başlangıç tarihi<input type="date" name="from" defaultValue={from} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-2" /></label>
              <label className="min-w-0 text-sm font-medium">Bitiş tarihi<input type="date" name="to" defaultValue={to} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-2" /></label>
              <label className="min-w-0 text-sm font-medium">Ödeme yöntemi
                <select name="method" defaultValue={method} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-2">
                  <option value="">Tümü</option>{Object.entries(methodLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}<option value="UNKNOWN">Belirtilmemiş</option>
                </select>
              </label>
              <label className="min-w-0 text-sm font-medium">Hareket yönü
                <select name="direction" defaultValue={direction} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-2">
                  <option value="">Giriş ve çıkış</option><option value="in">Giriş (+)</option><option value="out">Çıkış (−)</option>
                </select>
              </label>
              {isManager && <label className="min-w-0 text-sm font-medium">Kasa oturumu
                <select name="session" defaultValue={sessionFilter} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-2">
                  <option value="">Tüm oturumlar</option>
                  {sessionFilter && !sessions.some(session => session.id === sessionFilter) && <option value={sessionFilter}>Seçili oturum</option>}
                  {sessions.map(session => <option key={session.id} value={session.id}>{session.label}</option>)}
                </select>
              </label>}
            </div>
          </details>
          {invalidRange && <p role="alert" className="text-sm text-red-700">Başlangıç tarihi bitiş tarihinden sonra olamaz. Tarih filtresi uygulanmadı.</p>}
          {filterActive && <Link href={historyHref(1, undefined, true)} className="inline-flex min-h-10 items-center text-sm font-medium underline">Filtreleri temizle</Link>}
        </form>
        {movements.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{filterActive ? "Filtrelere uygun hareket bulunamadı." : "Henüz hareket yok."}</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {movements.map(movement => {
              const incoming = movement.amount.gt(0);
              const outgoing = movement.amount.lt(0);
              return <li key={movement.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 p-3 hover:bg-muted/30 sm:gap-3 sm:p-4">
                <span className={`mt-0.5 flex size-9 items-center justify-center rounded-full ${outgoing ? "bg-red-50 text-red-700" : incoming ? "bg-emerald-50 text-emerald-700" : "bg-muted text-muted-foreground"}`}>
                  {outgoing ? <ArrowUpRight size={18} aria-hidden="true" /> : <ArrowDownLeft size={18} aria-hidden="true" />}
                </span>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold">{movementLabels[movement.type]}</span>
                    <span className="rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground">{movement.method ? methodLabels[movement.method] : "Yöntem belirtilmemiş"}</span>
                  </div>
                  {movement.expense && <p className="text-sm font-medium">{movement.expense.category.name}</p>}
                  {movement.note && <p className="text-sm text-muted-foreground">{movement.note}</p>}
                  <p className="text-xs text-muted-foreground">{dateTime(movement.createdAt)} · {movement.user?.name || "Kullanıcı belirtilmemiş"}</p>
                  {movement.saleId && <Link href={`/sales/history/${movement.saleId}`} className="inline-flex min-h-8 items-center text-xs font-medium underline">Satış ayrıntısı</Link>}
                </div>
                <span className={`text-right text-sm font-semibold tabular-nums sm:text-base ${outgoing ? "text-red-700 dark:text-red-400" : incoming ? "text-emerald-700 dark:text-emerald-400" : ""}`}>{incoming ? "+" : ""}{money(movement.amount)}</span>
              </li>;
            })}
          </ul>
        )}
        <nav aria-label="Kasa hareket geçmişi sayfaları" className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm">
          {page <= 1 ? <span aria-disabled="true" className="text-muted-foreground">Önceki</span> : <Link className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 font-medium hover:bg-muted" href={historyHref(page - 1)}>Önceki</Link>}
          <span className="text-xs text-muted-foreground">{count ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, count)} / ${count} · ` : ""}Sayfa {page} / {pageCount}</span>
          {page >= pageCount ? <span aria-disabled="true" className="text-muted-foreground">Sonraki</span> : <Link className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 font-medium hover:bg-muted" href={historyHref(page + 1)}>Sonraki</Link>}
        </nav>
      </section>

      {isManager && (
        <section aria-labelledby="closed-sessions" className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-5">
          <h2 id="closed-sessions" className="text-lg font-semibold">Kapanan kasa oturumları</h2>
          {recentSessions.length === 0 ? <p className="text-sm text-muted-foreground">Henüz kapanan kasa oturumu yok.</p> :
            <div className="space-y-2">
              {recentSessions.map(session => (
                <details key={session.id} className="group rounded-xl border border-border bg-background">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl p-3 hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{session.closedAt ? dateTime(session.closedAt) : "—"}</span>
                      <span className="block text-xs text-muted-foreground">{session.closedBy?.name ?? session.openedBy.name} · Sayılan: {session.countedAmount === null ? "—" : money(session.countedAmount)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className={`rounded-full px-2 py-1 text-xs font-medium ${session.difference === null ? "bg-muted text-muted-foreground" : session.difference.isZero() ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>{session.difference === null ? "Fark kaydı yok" : session.difference.isZero() ? "Denk" : money(session.difference)}</span>
                      <ChevronDown size={18} aria-hidden="true" className="transition-transform group-open:rotate-180" />
                    </span>
                  </summary>
                  <div className="space-y-3 border-t border-border p-3">
                    <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
                      <div><dt className="text-xs text-muted-foreground">Açılış</dt><dd className="mt-1">{dateTime(session.openedAt)} · {session.openedBy.name}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Açılış nakdi</dt><dd className="mt-1 font-medium">{money(session.openingAmount)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Beklenen nakit</dt><dd className="mt-1 font-medium">{session.expectedAmount === null ? "—" : money(session.expectedAmount)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Sayılan nakit</dt><dd className="mt-1 font-medium">{session.countedAmount === null ? "—" : money(session.countedAmount)}</dd></div>
                    </dl>
                    <Link href={historyHref(1, session.id, true)} className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">Bu oturumun hareketlerini göster</Link>
                  </div>
                </details>
              ))}
            </div>}
        </section>
      )}
    </main>
  );
}
