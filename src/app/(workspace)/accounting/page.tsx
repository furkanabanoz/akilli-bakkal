import Link from "next/link";
import PartyOpeningForm from "./party-opening-form";
import PositionForm from "./position-form";
import { randomUUID } from "node:crypto";
import { remainingPosition } from "@/lib/accounting/party-positions";
import {
  Calculator,
  Wallet,
  CreditCard,
  TrendingUp,
  TrendingDown,
  Scale,
  BookOpen,
} from "lucide-react";

import { Prisma } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import {
  initializeAccounting,
  valueOpeningStock,
  valueEmptyOpeningStock,
  reconcileOpeningBalance,
  reconcileFinancialBalance,
  reverseOpeningBalance,
  beginAccountingTransition,
  cancelAccountingTransition,
  activateAccounting,
  undoOpeningStock,
  closeAccountingPeriod,
} from "./actions";
import { getAccountingReconciliation } from "@/lib/accounting/reconciliation";
import { loadFinancialAudit } from "@/lib/accounting/financial-audit";
import FinancialAuditPanel from "./financial-audit-panel";


export const dynamic = "force-dynamic";

const currency = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
});

const money = (value: Prisma.Decimal) =>
  currency.format(Number(value));

const accountTypes = {
  ASSET: "Varlık",
  LIABILITY: "Borç",
  EQUITY: "Özkaynak",
  REVENUE: "Gelir",
  EXPENSE: "Gider",
};

export default async function AccountingPage({ searchParams }: { searchParams?: Promise<{ position?: string | string[]; audit?: string | string[] }> } = {}) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const params = await searchParams;
  if (params?.audit === "1") {
    const audit = await loadFinancialAudit(user.storeId);
    return <FinancialAuditPanel audit={audit} storeName={user.storeName}/>;
  }
  const rawSearch = params?.position;
  const positionSearch = typeof rawSearch === "string" ? rawSearch.trim().slice(0, 100) : "";

  const [accounts, totals, entries, entryCount] =
    await prisma.$transaction([
      prisma.chartOfAccount.findMany({
        where: { storeId: user.storeId },
        orderBy: { code: "asc" },
      }),

      prisma.journalLine.groupBy({
        by: ["accountId"],
        orderBy: { accountId: "asc" },
        where: {
          account: { storeId: user.storeId },
          journalEntry: {
            storeId: user.storeId,
            status: "POSTED",
          },
        },
        _sum: {
          debit: true,
          credit: true,
        },
      }),

      prisma.journalEntry.findMany({
        where: {
          storeId: user.storeId,
          status: "POSTED",
        },
        orderBy: [
          { entryDate: "desc" },
          { entryNumber: "desc" },
        ],
        take: 20,
        include: {
          lines: {
            include: {
              account: true,
            },
          },
        },
      }),

      prisma.journalEntry.count({
        where: {
          storeId: user.storeId,
          status: "POSTED",
        },
      }),
    ], {
      isolationLevel: "RepeatableRead",
    });

  const reconciliation = await prisma.$transaction((tx) =>
    getAccountingReconciliation(tx, user.storeId),
  );

  const store = await prisma.store.findUniqueOrThrow({
    where: { id: user.storeId },
    select: { accountingStatus: true, accountingClosedBefore: true },
  });

  const canValueStock =
    user.role === "OWNER" &&
    store.accountingStatus === "PREPARING";
  const canUsePositions = canValueStock || store.accountingStatus === "ACTIVE";
  const positions = canUsePositions ? await prisma.partyPosition.findMany({
    where: { storeId: user.storeId, ...(positionSearch && { OR: [
      { id: positionSearch }, { customerId: positionSearch }, { supplierId: positionSearch },
      { reference: { contains: positionSearch, mode: "insensitive" as const } },
    ] }) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 30,
    include: { events: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  }) : [];
  const [unreviewedCustomers, unreviewedSuppliers] = store.accountingStatus === "ACTIVE" && user.role === "OWNER"
    ? await Promise.all([
      prisma.customer.findMany({ where: { storeId: user.storeId, balance: { lt: 0 } }, select: { id: true, name: true, balance: true }, orderBy: { id: "asc" }, take: 30 }),
      prisma.supplier.findMany({ where: { storeId: user.storeId, balance: { lt: 0 } }, select: { id: true, name: true, balance: true }, orderBy: { id: "asc" }, take: 30 }),
    ]) : [[], []];

  const openingEntries = canValueStock
    ? await prisma.journalEntry.findMany({
        where: {
          storeId: user.storeId,
          sourceType: "OPENING_BALANCE",
          status: "POSTED",
        },
        orderBy: { entryNumber: "desc" },
      })
    : [];

  const reversedIds = new Set(
    openingEntries
      .filter(entry =>
        entry.idempotencyKey?.startsWith("OPENING_REVERSAL:")
      )
      .map(entry => entry.sourceId)
  );

  const reversibleEntries = openingEntries.filter(entry =>
    entry.idempotencyKey?.startsWith("OPENING_RECONCILIATION:") &&
    !reversedIds.has(entry.id)
  );

  const pendingInventory = canValueStock
    ? await prisma.inventory.findMany({
        where: {
          storeId: user.storeId,
          inventoryValue: null,
          averageCost: null,
          product: { storeId: user.storeId },
        },
        include: {
          product: {
            select: {
              name: true,
              purchasePrice: true,
              unit: true,
            },
          },
        },
        orderBy: { product: { name: "asc" } },
        take: 100,
      })
    : [];

  const emptyUnvaluedStockCount = canValueStock ? await prisma.inventory.count({
    where: {
      storeId: user.storeId,
      quantity: 0,
      inventoryValue: null,
      averageCost: null,
      product: { storeId: user.storeId },
    },
  }) : 0;

  const valuedStockCount = await prisma.inventory.count({
    where: {
      storeId: user.storeId,
      OR: [
        { inventoryValue: { not: null } },
        { averageCost: { not: null } },
      ],
    },
  });

  const valuedInventory = canValueStock
    ? await prisma.inventory.findMany({
        where: {
          storeId: user.storeId,
          inventoryValue: { not: null },
          averageCost: { not: null },
          product: { storeId: user.storeId },
        },
        include: {
          product: {
            select: {
              name: true,
              stockMovements: {
                where: { storeId: user.storeId },
                orderBy: [
                  { createdAt: "desc" },
                  { id: "desc" },
                ],
                take: 1,
              },
            },
          },
        },
        orderBy: { product: { name: "asc" } },
        take: 100,
      })
    : [];

  const reversibleStock = valuedInventory.filter(item =>
    item.product.stockMovements[0]?.note?.startsWith("Açılış değerlemesi: ")
  );

  const stockJournalExists = reversibleEntries.some(entry =>
    entry.idempotencyKey === "OPENING_RECONCILIATION:153" ||
    entry.idempotencyKey?.startsWith("OPENING_RECONCILIATION:153:")
  );

  const activationReady =
    canValueStock &&
    reconciliation.openCashSessions === 0 &&
    reconciliation.missingInventoryCount === 0 &&
    reconciliation.invalidInventoryCount === 0 &&
    reconciliation.invalidJournalCount === 0 &&
    Object.values(reconciliation.productCredit).every(count => count === 0) &&
    reconciliation.journalDifference.isZero() &&
    reconciliation.unvaluedStockCount === 0 &&
    reconciliation.stock.difference.isZero() &&
    reconciliation.customers.difference.isZero() &&
    reconciliation.suppliers.difference.isZero();

  const cancellationReady =
    canValueStock &&
    reversibleEntries.length === 0 &&
    valuedStockCount === 0;

  const reconciliationRows = [
    { code: "153", label: "Ticari mallar", ...reconciliation.stock },
    { code: "120", label: "Müşteri alacakları", ...reconciliation.customers },
    { code: "320", label: "Tedarikçi borçları", ...reconciliation.suppliers },
  ];

  const openingOffsets = accounts.filter(account =>
    account.isActive &&
    (account.type === "EQUITY" || account.type === "LIABILITY") &&
    !["100", "102", "108", "120", "153", "320"].includes(account.code)
  );

  const totalMap = new Map(
    totals.map((row) => [row.accountId, row._sum]),
  );

  const balances = accounts.map((account) => {
    const total = totalMap.get(account.id);

    const debit = total?.debit ?? new Prisma.Decimal(0);
    const credit = total?.credit ?? new Prisma.Decimal(0);

    const balance =
      account.type === "ASSET" ||
      account.type === "EXPENSE"
        ? debit.minus(credit)
        : credit.minus(debit);

    return { ...account, debit, credit, balance };
  });

  function sumType(type: string) {
    return balances
      .filter((account) => account.type === type)
      .reduce(
        (sum, account) => sum.plus(account.balance),
        new Prisma.Decimal(0),
      );
  }

  const assets = sumType("ASSET");
  const liabilities = sumType("LIABILITY");
  const revenue = sumType("REVENUE");
  const expenses = sumType("EXPENSE");
  const profit = revenue.minus(expenses);

  const totalDebit = balances.reduce(
    (sum, account) => sum.plus(account.debit),
    new Prisma.Decimal(0),
  );

  const totalCredit = balances.reduce(
    (sum, account) => sum.plus(account.credit),
    new Prisma.Decimal(0),
  );

  const balanced = totalDebit.equals(totalCredit);

  const cards = [
    {
      label: "Toplam varlıklar",
      value: assets,
      icon: Wallet,
      color: "text-blue-600",
    },
    {
      label: "Toplam borçlar",
      value: liabilities,
      icon: CreditCard,
      color: "text-amber-600",
    },
    {
      label: "Toplam gelirler",
      value: revenue,
      icon: TrendingUp,
      color: "text-emerald-600",
    },
    {
      label: "Toplam giderler",
      value: expenses,
      icon: TrendingDown,
      color: "text-red-600",
    },
  ];

  return (
    <main data-ui-page="finance" className="min-w-0 tabular-nums bg-background text-foreground [overflow-wrap:anywhere] [&_input]:max-w-full [&_select]:max-w-full [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-emerald-700 min-h-screen p-4 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-emerald-100 p-3 text-emerald-700">
              <Calculator size={26} />
            </div>

            <div>
              <h1 className="text-2xl font-bold">
                Muhasebe yönetimi
              </h1>
              <p className="mt-1 text-sm text-gray-600">
                {user.storeName} · Tüm dönemler
              </p>
            </div>
          </div>

          <form action={initializeAccounting} className="print:hidden">
            <button
              type="submit"
              className="rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              {accounts.length === 0
                ? "Muhasebeyi başlat"
                : "Hesap planını tamamla"}
            </button>
          </form>
        </header>
        <nav aria-label="Muhasebe bölümleri" className="flex flex-wrap gap-2 border-y border-border py-3 text-sm font-medium print:hidden">
          <Link prefetch={false} href="/accounting?audit=1" className="inline-flex min-h-11 items-center rounded-lg border border-emerald-600 px-3 font-semibold hover:bg-muted">Finansal denetim merkezi</Link>
          <a href="#accounting-balances" className="inline-flex min-h-11 items-center rounded-lg border px-3 hover:bg-muted">Hesap planı ve mizan</a>
          <a href="#accounting-journal" className="inline-flex min-h-11 items-center rounded-lg border px-3 hover:bg-muted">Yevmiye kayıtları</a>
          {canUsePositions && <a href="#accounting-positions" className="inline-flex min-h-11 items-center rounded-lg border px-3 hover:bg-muted">Avans ve mahsuplar</a>}
          <a href="#accounting-exports" className="inline-flex min-h-11 items-center rounded-lg border px-3 hover:bg-muted">Dönem raporları</a>
          <Link href="/accounting/pos-reconciliation" className="inline-flex min-h-11 items-center rounded-lg border px-3 hover:bg-muted">POS mutabakat önizlemesi</Link>
          {user.role === "OWNER" && <Link href="/accounting/backups" className="inline-flex min-h-11 items-center rounded-lg border px-3 hover:bg-muted">Yedekleme ve kurtarma durumu</Link>}
        </nav>
        <form action="/accounting/trial-balance" aria-labelledby="accounting-exports" className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-card p-3 xl:grid-cols-4 print:hidden">
          <h2 id="accounting-exports" className="col-span-full scroll-mt-24 font-semibold">Dönem raporlarını indir</h2>
          <label className="min-w-0 text-sm font-medium xl:col-span-2">Başlangıç tarihi <input name="from" type="date" required className="mt-1 block min-h-10 w-full min-w-0 rounded-lg border border-gray-300 px-1 text-xs sm:px-2 sm:text-sm" /></label>
          <label className="min-w-0 text-sm font-medium xl:col-span-2">Bitiş tarihi <input name="to" type="date" required className="mt-1 block min-h-10 w-full min-w-0 rounded-lg border border-gray-300 px-1 text-xs sm:px-2 sm:text-sm" /></label>
          <button type="submit" className="min-h-10 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900 hover:underline underline-offset-4">Dönem mizanı CSV</button>
          <button name="report" value="summary" className="min-h-10 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900 hover:underline underline-offset-4">Gelir, bilanço ve nakit özeti CSV</button>
          <button formAction="/accounting/books" name="book" value="journal" className="min-h-10 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900 hover:underline underline-offset-4">Yevmiye CSV</button>
          <button formAction="/accounting/books" name="book" value="ledger" className="min-h-10 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900 hover:underline underline-offset-4">Büyük defter CSV</button>
        </form>

        {canUsePositions && <section className="space-y-3 rounded-xl border bg-card p-4">
          <h2 id="accounting-positions" className="scroll-mt-24 text-xl font-semibold">Cari avans ve mahsuplar</h2>
          <div className="grid gap-3 lg:grid-cols-3">
            <PositionForm operation="open" requestKey={randomUUID()} preparing={canValueStock} owner={user.role === "OWNER"} />
            {!canValueStock && <PositionForm operation="apply" requestKey={randomUUID()} preparing={false} owner={user.role === "OWNER"} />}
            {!canValueStock && user.role === "OWNER" && <PositionForm operation="settle" requestKey={randomUUID()} preparing={false} owner />}
            {user.role === "OWNER" && <PositionForm operation="reverse" requestKey={randomUUID()} preparing={canValueStock} owner />}
          </div>
          <p className="text-sm text-muted-foreground">Açık pozisyonlar: {reconciliation.positionControls.map(control => `${control.code}: ${money(control.actual)}`).join(" · ")}</p>
          <form action="/accounting" className="flex flex-wrap gap-2" role="search">
            <input name="position" aria-label="Cari pozisyon ara" placeholder="Pozisyon, cari kimliği veya belge referansı"
              maxLength={100} defaultValue={positionSearch} className="min-h-10 min-w-0 flex-1 rounded-md border px-3" />
            <button className="rounded-md border px-3 font-medium">Ara</button>
          </form>
          {positionSearch && positions.length === 0 && <p className="text-sm text-muted-foreground">Eşleşen pozisyon yok.</p>}
          {reconciliation.positionControls.some(control => !control.difference.isZero()) &&
            <p role="alert" className="text-sm text-destructive">Cari pozisyonlar ile muhasebe kontrol hesapları arasında fark var.</p>}
          {unreviewedCustomers.length + unreviewedSuppliers.length > 0 && <details className="rounded-md border p-2 text-sm">
            <summary className="cursor-pointer">Sınıflandırma bekleyen eski negatif bakiyeler</summary>
            <p className="mt-2 text-muted-foreground">Her tür için en çok 30 kayıt. Dayanak belge olmadan otomatik sınıflandırma yapılmaz.</p>
            <ul className="mt-2 space-y-1">
              {unreviewedCustomers.map(row => <li key={row.id}><Link className="underline" href={`/customers/${row.id}`}>{row.name}</Link> · {money(row.balance)} · <span className="break-all">{row.id}</span></li>)}
              {unreviewedSuppliers.map(row => <li key={row.id}><Link className="underline" href={`/suppliers/${row.id}`}>{row.name}</Link> · {money(row.balance)} · <span className="break-all">{row.id}</span></li>)}
            </ul>
          </details>}
          {positions.length > 0 && <div className="space-y-2">
            <h3 className="font-semibold">Son 30 pozisyon</h3>
            {positions.map(position => {
              const remaining = remainingPosition(position.events);
              return <details key={position.id} className="rounded-md border p-2 text-sm">
                <summary className="cursor-pointer break-words">{position.reference} · {position.kind === "ORDER_ADVANCE" ? "Sipariş avansı" : position.kind === "EXCESS" ? "Fazla tahsilat / ödeme" : "İade"} · {remaining.isZero() ? "Kapalı" : money(remaining)}</summary>
                <p className="mt-2 break-all">Pozisyon: {position.id}</p>
                <ul className="mt-1 space-y-1">
                  {position.events.map(event => <li key={event.id} className="break-all">
                    {event.kind === "OPEN" ? "Açılış" : event.kind === "APPLY" ? "Mahsup" : event.kind === "REVERSE" ? "Ters kayıt" : "Ödeme / tahsilatla kapama"} · {money(event.amount)} · {event.id}{event.documentId ? ` · Belge: ${event.documentId}` : ""}
                  </li>)}
                </ul>
              </details>;
            })}
          </div>}
        </section>}

        {user.role === "OWNER" && (
          <section className="space-y-5 rounded-xl border bg-white p-4">
            <h2 className="text-xl font-bold">Muhasebe geçiş merkezi</h2>
            {canValueStock && <PartyOpeningForm />}
            {store.accountingStatus === "ACTIVE" && <PartyOpeningForm correction />}
            {store.accountingStatus === "ACTIVE" && (
              <details className="rounded-xl border bg-card p-4">
                <summary className="cursor-pointer font-semibold">Muhasebe dönemi kilidi</summary>
                <form action={closeAccountingPeriod} className="mt-3 grid max-w-md gap-3 text-sm">
                  {store.accountingClosedBefore && <p>Kapalı son gün: {new Date(store.accountingClosedBefore.getTime() - 1).toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</p>}
                  <label>Bu gün dahil kayıtları kilitle <input name="through" type="date" required className="block rounded border px-2 py-2" /></label>
                  <label className="flex items-start gap-2"><input name="confirmed" type="checkbox" value="yes" required /> Kilidin geri alınamayacağını onaylıyorum.</label>
                  <button className="w-fit rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground">Dönemi kilitle</button>
                </form>
              </details>
            )}

            {store.accountingStatus === "LEGACY" && (
              <form action={beginAccountingTransition} className="space-y-3">
                <p className="text-sm text-amber-700">
                  Hazırlık başladığında satış, alış ve stok işlemleri
                  geçici olarak durdurulur.
                </p>

                {reconciliation.openCashSessions > 0 && (
                  <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">
                    <p className="font-semibold">
                      Muhasebe geçişi başlatılamıyor
                    </p>
                    <p className="mt-1">
                      {reconciliation.openCashSessions} açık kasa oturumu bulunmaktadır.
                      Açılış hazırlığını başlatmak için önce kasa oturumlarını kapatmalısınız.
                    </p>
                    <a href="/cash" className="mt-3 inline-block rounded-lg bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-800">
                      Kasa ve Giderler sayfasına git
                    </a>
                  </div>
                )}

                {valuedStockCount > 0 && (
                  <p className="text-sm text-red-700">
                    Önceden değerlenmiş stoklar mevcut.
                    Geçiş öncesinde ayrıca incelenmelidir.
                  </p>
                )}

                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="confirmed" value="yes" required />
                  İşlemlerin geçici olarak duracağını anladım.
                </label>

                <button
                  disabled={
                    reconciliation.openCashSessions > 0 ||
                    valuedStockCount > 0
                  }
                  className="rounded-xl bg-blue-700 px-4 py-3 text-white disabled:opacity-40"
                >
                  Açılış hazırlığını başlat
                </button>
              </form>
            )}

            {canValueStock && (
              <>
                <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
                  Hazırlık devam ediyor. Operasyonel işlemler geçici olarak
                  durdurulmuştur.
                </div>

                <div className="space-y-2 text-sm">
                  <p>Eksik stok değerlemesi: {reconciliation.unvaluedStockCount}</p>
                  <p>Eksik envanter kaydı: {reconciliation.missingInventoryCount}</p>
                  <p>Tutarsız envanter: {reconciliation.invalidInventoryCount}</p>
                  <p>Yevmiye denge farkı: {money(reconciliation.journalDifference)}</p>
                  <p>Tutarsız kesinleşmiş fiş: {reconciliation.invalidJournalCount}</p>
                  <p>Ürün veresiye mutabakat hatası: {Object.values(reconciliation.productCredit).reduce((sum, count) => sum + count, 0)}</p>
                  <p>Açık kasa: {reconciliation.openCashSessions}</p>
                  <p>Stok farkı: {money(reconciliation.stock.difference)}</p>
                  <p>Müşteri farkı: {money(reconciliation.customers.difference)}</p>
                  <p>Tedarikçi farkı: {money(reconciliation.suppliers.difference)}</p>
                </div>

                <form action={activateAccounting} className="space-y-4 rounded-xl border p-4">
                  <h3 className="font-semibold">Muhasebeyi aktive et</h3>

                  <div className="grid gap-3 sm:grid-cols-3">
                    {[
                      { name: "cash", label: "Gerçek kasa bakiyesi" },
                      { name: "bank", label: "Gerçek banka bakiyesi" },
                      { name: "pos", label: "Bekleyen POS tahsilatı" },
                    ].map(field => (
                      <label key={field.name} className="text-sm">
                        {field.label}
                        <input
                          name={field.name}
                          required
                          inputMode="decimal"
                          placeholder="0,00"
                          className="mt-1 w-full rounded-lg border p-2"
                        />
                      </label>
                    ))}
                  </div>

                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="confirmed" value="yes" required />
                    Açılış bakiyelerini ve mutabakat sonuçlarını doğruladım.
                  </label>

                  {!activationReady && (
                    <p className="text-sm text-amber-700">
                      Önce eksik değerlemeleri ve bakiye farklarını tamamlayın.
                    </p>
                  )}

                  <button
                    disabled={!activationReady}
                    className="rounded-xl bg-emerald-700 px-4 py-3 text-white disabled:opacity-40"
                  >
                    Muhasebeyi aktive et
                  </button>
                </form>

                <form action={cancelAccountingTransition} className="space-y-3 rounded-xl border p-4">
                  <h3 className="font-semibold">Hazırlığı iptal et</h3>

                  <p className="text-sm text-gray-600">
                    Kalan açılış fişi: {reversibleEntries.length} ·
                    Değerlenmiş stok: {valuedStockCount}
                  </p>

                  {!cancellationReady && (
                    <p className="text-sm text-amber-700">
                      Önce açılış fişlerini ve stok değerlemelerini geri alın.
                    </p>
                  )}

                  <textarea
                    name="note"
                    required
                    minLength={10}
                    maxLength={300}
                    placeholder="İptal gerekçesi"
                    className="w-full rounded-lg border p-2"
                  />

                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="confirmed" value="yes" required />
                    Eski çalışma düzenine dönmeyi onaylıyorum.
                  </label>

                  <button
                    disabled={!cancellationReady}
                    className="rounded-xl bg-red-700 px-4 py-3 text-white disabled:opacity-40"
                  >
                    Geçişi iptal et
                  </button>
                </form>
              </>
            )}

            {store.accountingStatus === "ACTIVE" && (
              <p className="rounded-xl bg-emerald-50 p-4 text-sm font-medium text-emerald-800">
                Muhasebe aktif. Açılış hazırlığı tamamlandı.
              </p>
            )}
          </section>
        )}

        {canValueStock && reversibleStock.length > 0 && (
          <section className="space-y-3 rounded-xl border bg-white p-4">
            <h2 className="text-lg font-semibold">Stok değerleme düzeltmeleri</h2>

            {stockJournalExists && (
              <p className="text-sm text-amber-700">
                Önce 153 Ticari Mallar açılış fişini ters kayıtla kaldırın.
              </p>
            )}

            {reversibleStock.map(item => (
              <details key={item.id} className="rounded-xl border p-4">
                <summary className="cursor-pointer font-medium">
                  {item.product.name} · {money(item.inventoryValue!)}
                </summary>

                <form action={undoOpeningStock} className="mt-3 space-y-3">
                  <input type="hidden" name="productId" value={item.productId} />
                  <input
                    type="hidden"
                    name="movementId"
                    value={item.product.stockMovements[0].id}
                  />

                  <textarea
                    name="note"
                    required
                    minLength={10}
                    maxLength={300}
                    placeholder="Değerleme düzeltme gerekçesi"
                    className="w-full rounded-lg border p-2"
                  />

                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="confirmed" value="yes" required />
                    Açılış değerlemesini geri almayı onaylıyorum.
                  </label>

                  <button
                    disabled={stockJournalExists}
                    className="rounded-lg bg-red-700 px-4 py-2 text-white disabled:opacity-40"
                  >
                    Değerlemeyi geri al
                  </button>
                </form>
              </details>
            ))}
          </section>
        )}


        {canValueStock && reversibleEntries.length > 0 && (
          <section className="space-y-4 rounded-xl border p-4">
            <h2 className="text-lg font-semibold">
              Açılış fişi düzeltmeleri
            </h2>

            <p className="text-sm text-gray-600">
              Hatalı fişler silinmez. Ters kayıt oluşturularak
              muhasebe etkileri sıfırlanır.
            </p>

            {reversibleEntries.map(entry => (
              <details key={entry.id} className="rounded-xl border p-4">
                <summary className="cursor-pointer font-medium">
                  #{entry.entryNumber} · {entry.description}
                </summary>

                <form action={reverseOpeningBalance} className="mt-4 space-y-3">
                  <input type="hidden" name="entryId" value={entry.id} />

                  <p className="text-sm">{entry.reference}</p>

                  <label className="block text-sm">
                    Düzeltme gerekçesi
                    <textarea
                      name="note"
                      required
                      minLength={10}
                      maxLength={300}
                      className="mt-1 w-full rounded-lg border p-2"
                    />
                  </label>

                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="confirmed" value="yes" required />
                    Bu fişin muhasebe etkisini ters kayıtla kaldırmayı onaylıyorum.
                  </label>

                  <button className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white">
                    Ters kayıt oluştur
                  </button>
                </form>
              </details>
            ))}
          </section>
        )}


        <section className="rounded-xl border bg-white p-4">
          <h2 className="text-lg font-semibold">Muhasebe durumu</h2>
          <p className="mt-2 text-sm font-medium">
            {{
              LEGACY: "Eski çalışma düzeni",
              PREPARING: "Açılış hazırlığı",
              ACTIVE: "Muhasebe aktif",
            }[store.accountingStatus]}
          </p>
        </section>

        {canValueStock && (
          <section className="space-y-4 rounded-xl border bg-white p-4">
            <h2 className="text-lg font-semibold">Açılış stok değerlemesi</h2>

            <p className="text-sm text-gray-600">
              Mevcut alış fiyatı yalnızca referanstır.
              Gerçek birim maliyeti doğrulayarak kaydedin.
              Stok miktarı değiştirilmeyecektir.
            </p>

            <p className="text-sm font-medium">
              Gösterilen: {pendingInventory.length} ·
              Kalan: {reconciliation.unvaluedStockCount}
            </p>
            {emptyUnvaluedStockCount > 0 && (
              <form action={valueEmptyOpeningStock} className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm">
                <h3 className="font-semibold">Sıfır stoklar için toplu değerleme</h3>
                <p>{emptyUnvaluedStockCount} ürünün stok miktarı sıfır ve değerlemesi boş. Her tıklamada en fazla 100 ürün sıfır maliyetle değerlenir; stok adedi değişmez. Miktarı sıfırdan büyük ürünlerin gerçek birim maliyeti ayrıca doğrulanmalıdır.</p>
                <label className="flex items-start gap-2">
                  <input type="checkbox" name="confirmed" value="yes" required />
                  Yalnızca sıfır stokları sıfır maliyetle değerlemeyi onaylıyorum.
                </label>
                <button className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white">İlk 100 sıfır stoku değerle</button>
              </form>
            )}

            {pendingInventory.map(item => (
              <form
                key={item.id}
                action={valueOpeningStock}
                className="grid items-end gap-3 rounded-xl border p-4 lg:grid-cols-4"
              >
                <input type="hidden" name="productId" value={item.productId} />
                <input type="hidden" name="quantity" value={item.quantity.toFixed(3)} />

                <div>
                  <p className="font-semibold">{item.product.name}</p>
                  <p className="text-sm text-gray-600">
                    Stok: {item.quantity.toString()} · {item.product.unit}
                  </p>
                  <p className="text-xs text-gray-600">
                    Kayıtlı alış fiyatı: {money(item.product.purchasePrice)}
                  </p>
                </div>

                <label className="text-sm">
                  Doğrulanan birim maliyet
                  <input
                    name="unitCost"
                    inputMode="decimal"
                    required
                    defaultValue={item.quantity.isZero() ? "0" : ""}
                    placeholder="0,00"
                    className="mt-1 w-full rounded-lg border p-2"
                  />
                </label>

                <label className="text-sm">
                  Maliyet kaynağı / açıklama
                  <input
                    name="note"
                    required
                    minLength={3}
                    maxLength={300}
                    placeholder="Fatura veya maliyet kaydı"
                    className="mt-1 w-full rounded-lg border p-2"
                  />
                </label>

                <button className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">
                  Değerlemeyi onayla
                </button>
              </form>
            ))}

            {pendingInventory.length === 0 && (
              <p className="text-sm text-gray-600">
                {reconciliation.unvaluedStockCount === 0
                  ? "Tüm stokların açılış değerlemesi tamamlandı."
                  : "Eksik veya tutarsız stok değerleri ayrıca incelenmelidir."}
              </p>
            )}
          </section>
        )}


        <section className="space-y-4 rounded-xl border bg-white p-4">
          <div>
            <h2 className="text-lg font-semibold">Muhasebe mutabakatı</h2>
            <p className="text-sm text-gray-600">
              Operasyonel bakiyeler ile muhasebe kayıtlarının karşılaştırılması.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border p-4">
              <p className="text-sm text-gray-600">Değerlemesi eksik stok</p>
              <p className="text-2xl font-bold">{reconciliation.unvaluedStockCount}</p>
            </div>
            <div className="rounded-xl border p-4">
              <p className="text-sm text-gray-600">Açık kasa oturumu</p>
              <p className="text-2xl font-bold">{reconciliation.openCashSessions}</p>
            </div>
          </div>
          {reconciliation.invalidJournalCount > 0 && <p role="alert" className="rounded border border-amber-400 p-3">
            {reconciliation.invalidJournalCount} kesinleşmiş fişte satır, mağaza kapsamı veya borç/alacak dengesi tutarsız.
          </p>}

          {Object.values(reconciliation.productCredit).some(count => count > 0) && <p role="alert" className="rounded border border-amber-400 p-3">
            Ürün veresiye mutabakatı: {reconciliation.productCredit.invalidLines} ürün satırı, {reconciliation.productCredit.invalidCustomers} müşteri, {reconciliation.productCredit.invalidSettlements} tahsilat tutarsız. Kayıtları inceleyin.
          </p>}
          <div role="region" aria-label="Muhasebe mutabakatı" tabIndex={0} className="overflow-x-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700">
            <table className="[&_.text-right]:whitespace-nowrap w-full min-w-[540px] text-left text-sm">
              <thead className="border-b text-left text-gray-600">
                <tr>
                  <th scope="col" className="p-3">Hesap</th>
                  <th scope="col" className="p-3 text-right">Sistem</th>
                  <th scope="col" className="p-3 text-right">Muhasebe</th>
                  <th scope="col" className="p-3 text-right">Fark</th>
                </tr>
              </thead>
              <tbody>
                {reconciliationRows.map(row => (
                  <tr key={row.code} className="border-b">
                    <td className="p-3">{row.code} · {row.label}</td>
                    <td className="p-3 text-right">
                      {row.code === "153" && reconciliation.unvaluedStockCount > 0
                        ? "Eksik değerleme"
                        : money(row.actual)}
                    </td>
                    <td className="p-3 text-right">{money(row.accounting)}</td>
                    <td className={`p-3 text-right font-semibold ${
                      row.difference.isZero() ? "text-emerald-700" : "text-amber-700"
                    }`}>
                      {row.code === "153" && reconciliation.unvaluedStockCount > 0
                        ? "Bekliyor"
                        : money(row.difference)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>


          {canValueStock && reconciliation.openCashSessions === 0 && (
            <div className="space-y-3">
              {reconciliationRows.filter(row =>
                !row.difference.isZero() &&
                (row.code !== "153" || reconciliation.unvaluedStockCount === 0)
              ).map(row => (
                <form
                  key={row.code}
                  action={reconcileOpeningBalance}
                  className="space-y-3 rounded-xl border p-4"
                >
                  <h3 className="font-semibold">
                    {row.label} · {money(row.difference)}
                  </h3>

                  <input type="hidden" name="accountCode" value={row.code} />
                  <input type="hidden" name="difference" value={row.difference.toFixed(2)} />

                  <label className="block text-sm">
                    Doğrulanmış karşı hesap
                    <select
                      name="offsetAccountCode"
                      required
                      defaultValue=""
                      className="mt-1 w-full rounded-lg border p-2"
                    >
                      <option value="">Hesap seçin</option>
                      {openingOffsets.map(account => (
                        <option key={account.id} value={account.code}>
                          {account.code} · {account.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-sm">
                    Belge ve mutabakat açıklaması
                    <textarea
                      name="note"
                      required
                      minLength={10}
                      maxLength={300}
                      className="mt-1 w-full rounded-lg border p-2"
                    />
                  </label>

                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="confirmed" value="yes" required />
                    Farkı ve karşı hesabı doğruladım.
                  </label>

                  <button
                    disabled={openingOffsets.length === 0}
                    className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Açılış farkını kaydet
                  </button>
                </form>
              ))}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: "Kasa", value: reconciliation.cash },
              { label: "Banka", value: reconciliation.bank },
              { label: "POS", value: reconciliation.pos },
            ].map(item => (
              <div key={item.label} className="rounded-xl border p-4">
                <p className="text-sm text-gray-600">{item.label}</p>
                <p className="text-xl font-bold">{money(item.value)}</p>
                <p className="text-xs text-gray-600">Muhasebe bakiyesi · Doğrulanmalı</p>
              </div>
            ))}
          </div>


          {canValueStock && reconciliation.openCashSessions === 0 && (
            <div className="space-y-4">
              <h3 className="font-semibold">
                Finansal açılış bakiyeleri
              </h3>

              {[
                { code: "100", label: "Kasa", value: reconciliation.cash },
                { code: "102", label: "Banka", value: reconciliation.bank },
                { code: "108", label: "POS", value: reconciliation.pos },
              ].map(item => (
                <form
                  key={item.code}
                  action={reconcileFinancialBalance}
                  className="space-y-3 rounded-xl border p-4"
                >
                  <h4 className="font-semibold">
                    {item.code} · {item.label}
                  </h4>

                  <p className="text-sm text-gray-600">
                    Muhasebe bakiyesi: {money(item.value)}
                  </p>

                  <input type="hidden" name="accountCode" value={item.code} />
                  <input type="hidden" name="expectedBalance" value={item.value.toFixed(2)} />

                  <label className="block text-sm">
                    Doğrulanan gerçek bakiye
                    <input
                      name="balance"
                      required
                      inputMode="decimal"
                      placeholder="0,00"
                      className="mt-1 w-full rounded-lg border p-2"
                    />
                  </label>

                  <label className="block text-sm">
                    Doğrulanmış karşı hesap
                    <select
                      name="offsetAccountCode"
                      required
                      defaultValue=""
                      className="mt-1 w-full rounded-lg border p-2"
                    >
                      <option value="">Hesap seçin</option>
                      {openingOffsets.map(account => (
                        <option key={account.id} value={account.code}>
                          {account.code} · {account.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-sm">
                    Belge ve açıklama
                    <textarea
                      name="note"
                      required
                      minLength={10}
                      maxLength={300}
                      className="mt-1 w-full rounded-lg border p-2"
                    />
                  </label>

                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="confirmed"
                      value="yes"
                      required
                    />
                    Gerçek bakiyeyi ve karşı hesabı doğruladım.
                  </label>

                  <button
                    disabled={openingOffsets.length === 0}
                    className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Bakiye farkını kaydet
                  </button>
                </form>
              ))}

              <p className="text-xs text-gray-600">
                Bakiye zaten eşitse fark kaydı oluşturmayın.
                Eşit bakiyeler aktivasyon sırasında doğrulanacaktır.
              </p>
            </div>
          )}

          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            Açılış değerleri doğrulanmadan ve bakiye farkları giderilmeden
            muhasebe geçişi tamamlanmış sayılmaz.
          </p>
        </section>




        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Muhasebe entegrasyonu geliştirme aşamasındadır.
          Bu ekran yalnızca muhasebeleştirilmiş kayıtları
          gösterir. Mevcut satış ve alış geçmişi henüz
          tamamen aktarılmamıştır.
        </div>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map((card) => (
            <article
              key={card.label}
              className="rounded-xl border border-gray-200 bg-white p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-gray-600">
                  {card.label}
                </p>
                <card.icon size={22} className={card.color} />
              </div>

              <p className="mt-4 break-words text-2xl font-bold">
                {money(card.value)}
              </p>
            </article>
          ))}
        </section>

        <section className="grid gap-4 lg:grid-cols-2">
          <article className="rounded-xl border border-gray-200 bg-white p-6">
            <p className="text-sm text-gray-600">
              Kayıtlı gelir - gider farkı
            </p>

            <p className={`mt-3 text-2xl font-bold ${
              profit.gte(0)
                ? "text-emerald-700"
                : "text-red-600"
            }`}>
              {money(profit)}
            </p>

            <p className="mt-3 text-xs text-gray-600">
              Vergi ve eksik muhasebe kayıtları nedeniyle
              kesin dönem kârı değildir.
            </p>
          </article>

          <article className="rounded-xl border border-gray-200 bg-white p-6">
            <div className="flex items-center gap-2">
              <Scale size={20} />
              <h2 className="font-semibold">
                Muhasebe denge kontrolü
              </h2>
            </div>

            <div className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-3">
                <span>Toplam borç</span>
                <strong>{money(totalDebit)}</strong>
              </div>

              <div className="flex justify-between gap-3">
                <span>Toplam alacak</span>
                <strong>{money(totalCredit)}</strong>
              </div>

              <div className="flex justify-between gap-3">
                <span>Fark</span>
                <strong>
                  {money(totalDebit.minus(totalCredit))}
                </strong>
              </div>

              <p className={`rounded-xl p-3 font-medium ${
                entryCount === 0
                  ? "bg-gray-50 text-gray-600"
                  : balanced
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-red-50 text-red-700"
              }`}>
                {entryCount === 0
                  ? "Henüz kesinleşmiş kayıt yok"
                  : balanced
                    ? "Borç ve alacak toplamları eşit"
                    : "Muhasebe dengesi hatalı"}
              </p>
            </div>
          </article>
        </section>

        <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 p-4">
            <h2 id="accounting-balances" className="scroll-mt-24 font-semibold">Hesap planı ve mizan</h2>
            <p className="mt-1 text-sm text-gray-600">
              {accounts.length} hesap · Tüm dönemler
            </p>
          </div>

          <div role="region" aria-label="Hesap planı ve mizan" tabIndex={0} className="overflow-x-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700">
            <table className="[&_.text-right]:whitespace-nowrap w-full whitespace-nowrap text-left text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th scope="col" className="p-4">Kod</th>
                  <th scope="col" className="p-4">Hesap adı</th>
                  <th scope="col" className="p-4">Tür</th>
                  <th scope="col" className="p-3 text-right text-foreground">Borç</th>
                  <th scope="col" className="border-l border-border p-3 text-right text-foreground">Alacak</th>
                  <th scope="col" className="p-3 text-right">Bakiye</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {balances.map((account) => (
                  <tr key={account.id} className="hover:bg-gray-50">
                    <td className="p-4 font-mono font-semibold">
                      {account.code}
                    </td>
                    <td className="p-4 font-medium">
                      {account.name}
                      {!account.isActive && " · Pasif"}
                    </td>
                    <td className="p-4 text-gray-600">
                      {accountTypes[account.type]}
                    </td>
                    <td className="p-3 text-right">
                      {money(account.debit)}
                    </td>
                    <td className="p-3 text-right">
                      {money(account.credit)}
                    </td>
                    <td className="p-3 text-right font-semibold">
                      {money(account.balance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {accounts.length === 0 && (
              <p className="p-8 text-center text-sm text-gray-600">
                Başlamak için muhasebe hesap planını oluşturun.
              </p>
            )}
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 p-4">
            <div className="flex items-center gap-2">
              <BookOpen size={20} />
              <h2 id="accounting-journal" className="scroll-mt-24 font-semibold">
                Son yevmiye kayıtları
              </h2>
            </div>

            <p className="mt-1 text-sm text-gray-600">
              {entryCount} kesinleşmiş fiş · Son 20 kayıt
            </p>
          </div>

          {entries.length === 0 ? (
            <div className="p-10 text-center">
              <BookOpen
                size={32}
                className="mx-auto text-gray-400"
              />
              <p className="mt-3 font-medium">
                Henüz muhasebe kaydı bulunmuyor
              </p>
              <p className="mt-1 text-sm text-gray-600">
                Muhasebeleştirilen işlemler burada gösterilecek.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {entries.map((entry) => (
                <details key={entry.id} className="p-5">
                  <summary className="cursor-pointer">
                    <span className="font-semibold">
                      #{entry.entryNumber} · {entry.description}
                    </span>
                    <span className="ml-3 text-xs text-gray-600">
                      {entry.entryDate.toLocaleDateString("tr-TR", {
                        timeZone: "UTC",
                      })}
                    </span>
                  </summary>

                  <div role="region" aria-label="Yevmiye satırları" tabIndex={0} className="mt-4 overflow-x-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700">
                    <table className="[&_.text-right]:whitespace-nowrap w-full whitespace-nowrap text-sm">
                      <thead className="text-gray-600">
                        <tr>
                          <th scope="col" className="p-2 text-left">Hesap</th>
                          <th scope="col" className="p-2 text-right">Borç</th>
                          <th scope="col" className="p-2 text-right">Alacak</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entry.lines.map((line) => (
                          <tr key={line.id} className="border-t border-gray-100">
                            <td className="p-2">
                              {line.account.code} · {line.account.name}
                            </td>
                            <td className="p-2 text-right">
                              {money(line.debit)}
                            </td>
                            <td className="p-2 text-right">
                              {money(line.credit)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              ))}
            </div>
          )}
        </section>

        <footer className="border-t border-gray-200 py-5 text-xs text-gray-400">
          © {new Date().getFullYear()} Akıllı Bakkal
          {" · "} Muhasebe yönetimi
        </footer>
      </div>
    </main>
  );
}
