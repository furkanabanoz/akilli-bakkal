import { getFinancialSalesTotals } from "@/lib/accounting/report-totals";

import Link from "next/link";
import {
  ArrowDownRight,
  Boxes,
  CircleAlert,
  CircleDollarSign,
  Package,
  PackagePlus,
  ReceiptText,
  ShoppingCart,
  ChartNoAxesCombined,
  ArrowRight,
  History,
  TrendingUp,
  Truck,
  Wallet,
} from "lucide-react";

import { requireWorkspaceUser } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { paymentMethodLabel } from "@/lib/payment-labels";
import type { Prisma } from "@/generated/prisma/client";

export const dynamic = "force-dynamic";

const quantityFormat = new Intl.NumberFormat("tr-TR", {
  maximumFractionDigits: 3,
});

const currencyFormat = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
});

const dateFormat = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "long",
  timeZone: "UTC",
});

const shortDateFormat = new Intl.DateTimeFormat("tr-TR", {
  weekday: "short",
  day: "numeric",
  timeZone: "UTC",
});

type DailyTotal = {
  day: string;
  total: Prisma.Decimal;
};

type GrossProfitSummary = {
  grossProfit: Prisma.Decimal;
  unknownCostCount: number;
};

export default async function Home() {
  const user = await requireWorkspaceUser("/");
  const storeId = user.storeId;
  const isManager = user.role === "OWNER" || user.role === "MANAGER";
  const now = new Date();
  const todayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const tomorrowStart = new Date(todayStart.getTime() + 86_400_000);
  const weekStart = new Date(todayStart.getTime() - 6 * 86_400_000);

  const [
    totalProducts,
    activeProducts,
    inventory,
    recentProducts,
    recentSales,
    openCashSession,
    ownSalesToday,
    financialData,
  ] = await Promise.all([
    prisma.product.count({
      where: { storeId },
    }),

    prisma.product.count({
      where: {
        storeId,
        active: true,
      },
    }),

    prisma.product.findMany({
      where: {
        storeId,
        active: true,
      },
      select: {
        id: true,
        name: true,
        minStock: true,
        category: {
          select: { name: true },
        },
        inventory: {
          select: { quantity: true },
        },
      },
    }).then((products) =>
      products.map((product) => ({
        quantity: product.inventory?.quantity ?? 0,
        product: {
          id: product.id,
          name: product.name,
          minStock: product.minStock,
          category: product.category,
        },
      })),
    ),

    prisma.product.findMany({
      where: { storeId },
      select: {
        id: true,
        name: true,
        salePrice: true,
        active: true,
        category: {
          select: { name: true },
        },
        inventory: {
          select: { quantity: true },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 5,
    }),

    prisma.sale.findMany({
      where: {
        storeId,
        ...(user.role === "CASHIER" ? { userId: user.id } : {}),
      },
      select: {
        id: true,
        createdAt: true,
        total: true,
        paymentMethod: true,
        status: true,
        user: { select: { name: true } },
        customer: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),

    prisma.cashSession.findFirst({
      where: { storeId, closedAt: null },
      select: { id: true, openingAmount: true, openedAt: true },
      orderBy: { openedAt: "desc" },
    }),

    isManager
      ? Promise.resolve(0)
      : prisma.sale.count({
          where: {
            storeId,
            userId: user.id,
            status: { not: "VOIDED" },
            createdAt: { gte: todayStart, lt: tomorrowStart },
          },
        }),

    isManager
      ? Promise.all([
          prisma.sale.aggregate({
            where: {
              storeId,
              createdAt: { gte: todayStart, lt: tomorrowStart },
            },
            _sum: { total: true },
          }),
          prisma.sale.count({
            where: {
              storeId,
              createdAt: { gte: todayStart, lt: tomorrowStart },
            },
          }),
          prisma.saleReturn.aggregate({
            where: {
              storeId,
              createdAt: { gte: todayStart, lt: tomorrowStart },
            },
            _sum: { total: true },
          }),
          prisma.expense.aggregate({
            where: {
              storeId,
              createdAt: { gte: todayStart, lt: tomorrowStart },
            },
            _sum: { amount: true },
          }),
          prisma.$queryRaw<GrossProfitSummary[]>`
            SELECT
              COALESCE(SUM(CASE
                WHEN COALESCE(si."costAmount", si."unitCost") IS NOT NULL
                THEN
                  si."lineTotal" * 100 / (100 + si."vatRate")
                  - COALESCE(
                      si."costAmount",
                      si."unitCost" * si."quantity"
                    )
                ELSE 0
              END), 0)::numeric AS "grossProfit",
              COUNT(*) FILTER (WHERE COALESCE(si."costAmount", si."unitCost") IS NULL)::INTEGER AS "unknownCostCount"
            FROM "SaleItem" si
            JOIN "Sale" s ON s."id" = si."saleId"
            WHERE s."storeId" = ${storeId}
              AND s."createdAt" >= ${todayStart}
              AND s."createdAt" < ${tomorrowStart}
          `,
          prisma.$queryRaw<GrossProfitSummary[]>`
            SELECT
              COALESCE(SUM(CASE
                WHEN COALESCE(sri."costAmount", si."costAmount", si."unitCost") IS NOT NULL
                THEN
                  sri."lineTotal" * 100 / (100 + si."vatRate")
                  - COALESCE(
                      sri."costAmount",
                      si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0),
                      si."unitCost" * sri."quantity"
                    )
                ELSE 0
              END), 0)::numeric AS "grossProfit",
              COUNT(*) FILTER (WHERE COALESCE(sri."costAmount", si."costAmount", si."unitCost") IS NULL)::INTEGER AS "unknownCostCount"
            FROM "SaleReturnItem" sri
            JOIN "SaleReturn" sr ON sr."id" = sri."returnId"
            JOIN "SaleItem" si ON si."id" = sri."saleItemId"
            WHERE sr."storeId" = ${storeId}
              AND sr."createdAt" >= ${todayStart}
              AND sr."createdAt" < ${tomorrowStart}
          `,
          prisma.$queryRaw<DailyTotal[]>`
            SELECT
              to_char(s."createdAt", 'YYYY-MM-DD') AS day,
              COALESCE(SUM(s."total"), 0)::numeric AS total
            FROM "Sale" s
            WHERE s."storeId" = ${storeId}
              AND s."createdAt" >= ${weekStart}
              AND s."createdAt" < ${tomorrowStart}
            GROUP BY day
          `,
          prisma.$queryRaw<DailyTotal[]>`
            SELECT
              to_char(sr."createdAt", 'YYYY-MM-DD') AS day,
              COALESCE(SUM(sr."total"), 0)::numeric AS total
            FROM "SaleReturn" sr
            WHERE sr."storeId" = ${storeId}
              AND sr."createdAt" >= ${weekStart}
              AND sr."createdAt" < ${tomorrowStart}
            GROUP BY day
          `,
          prisma.$queryRaw<DailyTotal[]>`
            SELECT
              to_char(e."createdAt", 'YYYY-MM-DD') AS day,
              COALESCE(SUM(e."amount"), 0)::numeric AS total
            FROM "Expense" e
            WHERE e."storeId" = ${storeId}
              AND e."createdAt" >= ${weekStart}
              AND e."createdAt" < ${tomorrowStart}
            GROUP BY day
          `,
          prisma.customer.aggregate({
            where: { storeId, balance: { gt: 0 } },
            _sum: { balance: true },
          }),
          prisma.supplier.aggregate({
            where: { storeId, balance: { gt: 0 } },
            _sum: { balance: true },
          }),
        ])
      : Promise.resolve(null),
  ]);

  const lowStock = inventory
    .filter(
      (item) =>
        Number(item.quantity) <= Number(item.product.minStock),
    )
    .sort(
      (a, b) =>
        Number(a.quantity) - Number(b.quantity),
    );

  const totalStock = inventory.reduce(
    (sum, item) => sum + Number(item.quantity),
    0,
  );

  const todayRevenue = financialData
    ? Number(financialData[0]._sum.total ?? 0) -
      Number(financialData[2]._sum.total ?? 0)
    : 0;
  const financialTotals = isManager
    ? await prisma.$transaction(
        (tx) => getFinancialSalesTotals(
          tx,
          storeId,
          todayStart,
          tomorrowStart,
        ),
        { isolationLevel: "RepeatableRead" },
      )
    : null;

  const todayGrossProfit = Number(financialTotals?.grossProfit ?? 0);
  const unknownCostCount = financialTotals?.unknownCostCount ?? 0;
  const todayExpenses = financialData
    ? Number(financialData[3]._sum.amount ?? 0)
    : 0;
  const netProfit = todayGrossProfit - todayExpenses;
  const currency = (amount: number) => currencyFormat.format(amount);
  const trendSales = new Map(
    financialData?.[6].map((row) => [row.day, Number(row.total)]) ?? [],
  );
  const trendReturns = new Map(
    financialData?.[7].map((row) => [row.day, Number(row.total)]) ?? [],
  );
  const trendExpenses = new Map(
    financialData?.[8].map((row) => [row.day, Number(row.total)]) ?? [],
  );
  const weeklySales = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart.getTime() + index * 86_400_000);
    const day = date.toISOString().slice(0, 10);
    return {
      date,
      day,
      revenue: (trendSales.get(day) ?? 0) - (trendReturns.get(day) ?? 0),
      expenses: trendExpenses.get(day) ?? 0,
    };
  });
  const maxWeeklyRevenue = Math.max(
    1,
    ...weeklySales.map((item) => Math.abs(item.revenue)),
  );
  const weeklyExpensesTotal = weeklySales.reduce(
    (sum, item) => sum + item.expenses,
    0,
  );

  const stats = [
    ...(financialData
      ? [
          {
            label: "Bugünkü net ciro",
            value: currency(todayRevenue),
            description: `${financialData[1]} satış işlemi · KDV dahil, iade ve iptaller düşüldü`,
            icon: ChartNoAxesCombined,
            href: "/reports",
          },
          {
            label: "Brüt kâr",
            value: unknownCostCount > 0 ? "Hesaplanamadı" : currency(todayGrossProfit),
            description:
              unknownCostCount > 0
                ? `${unknownCostCount} kalemin maliyeti bilinmiyor`
                : "KDV hariç gelir eksi satış maliyeti",
            icon: TrendingUp,
            href: "/reports",
          },
          {
            label: "Tahmini faaliyet sonucu",
            value: unknownCostCount > 0 ? "Hesaplanamadı" : currency(netProfit),
            description:
              unknownCostCount > 0
                ? `${unknownCostCount} maliyet bilinmiyor · gider: ${currency(todayExpenses)}`
                : `Kayıtlı giderler düşüldü: ${currency(todayExpenses)}`,
            icon: CircleDollarSign,
            href: "/reports",
          },
          {
            label: "Müşteri alacakları",
            value: currency(Number(financialData[9]._sum.balance ?? 0)),
            description: "Açık müşteri bakiyesi",
            icon: ReceiptText,
            href: "/customers",
          },
          {
            label: "Tedarikçi borçları",
            value: currency(Number(financialData[10]._sum.balance ?? 0)),
            description: "Açık tedarikçi bakiyesi",
            icon: Truck,
            href: "/suppliers",
          },
        ]
      : [
          {
            label: "Bugünkü satışlarım",
            value: String(ownSalesToday),
            description: "Tamamlanan satış işlemleri",
            icon: ReceiptText,
            href: "/sales/history",
          },
        ]),
    {
      label: "Toplam ürün",
      value: String(totalProducts),
      description: `${activeProducts} aktif ürün`,
      icon: Package,
      href: "/products",
    },
    {
      label: "Toplam stok",
      value: quantityFormat.format(totalStock),
      description: "Aktif ürünlerin toplam miktarı",
      icon: Boxes,
      href: "/products",
    },
    {
      label: "Kritik stok",
      value: `${lowStock.length} ürün`,
      description: "Minimum seviyede veya altında",
      icon: CircleAlert,
      href: "/products",
    },
    {
      label: "Satış raporu",
      value: "Satış geçmişi",
      description: "Gerçekleşen satışları görüntüle",
      icon: ChartNoAxesCombined,
      href: "/sales/history",
    },
  ];

  const userName = user.name ?? "Hoş geldin";

  return (
    <main className="min-h-screen bg-[#f7f8fa] text-[#202923]">
      <section className="min-w-0">
        <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-4 sm:px-8">
          <div>
            <h1 className="text-base font-semibold">Gösterge paneli</h1>
            <p className="text-xs text-gray-500">
              {user.storeName} · {dateFormat.format(todayStart)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isManager && (
              <Link
                href="/products/new"
                className="inline-flex min-h-10 items-center justify-center rounded-xl border border-gray-200 px-4 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                Ürün ekle
              </Link>
            )}
            <Link
              href="/sales"
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              <ShoppingCart size={17} aria-hidden="true" />
              Satış başlat
            </Link>
          </div>
        </header>

        <div className="mx-auto max-w-[1500px] space-y-7 p-4 sm:p-8">

            {/* KARŞILAMA */}
            <section>
              <h2 className="text-2xl font-bold sm:text-3xl">
                Merhaba, {userName}!
              </h2>

              <p className="mt-2 text-sm text-gray-500">
                İşletmenin güncel ürün ve stok durumu.
              </p>
            </section>

            {/* İSTATİSTİKLER */}
            <section
              aria-label="İşletme istatistikleri"
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
            >
              {stats.map((stat) => {
                const Icon = stat.icon;

                return (
                  <Link
                    key={stat.label}
                    href={stat.href}
                    className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-emerald-200 hover:shadow-md"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm text-gray-500">
                        {stat.label}
                      </p>

                      <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
                        <Icon size={20} aria-hidden="true" />
                      </span>
                    </div>

                    <p className="mt-4 break-words text-2xl font-bold">
                      {stat.value}
                    </p>

                    <p className="mt-3 text-xs text-gray-500">
                      {stat.description}
                    </p>
                  </Link>
                );
              })}
            </section>

            {financialData && (
              <section
                aria-label="Son yedi günlük net satış"
                className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">Satış trendi</h2>
                    <p className="mt-1 text-sm text-gray-500">
                      Son 7 gün · iade ve iptaller düşülmüştür
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-600">
                    <ArrowDownRight
                      size={17}
                      className="text-amber-600"
                      aria-hidden="true"
                    />
                    Kayıtlı gider: {currency(weeklyExpensesTotal)}
                  </div>
                </div>

                {weeklySales.some((item) => item.revenue !== 0) ? (
                  <div
                    role="list"
                    aria-label="Son yedi günün günlük net satışları"
                    className="mt-6 grid grid-cols-7 gap-2 sm:gap-4"
                  >
                    {weeklySales.map((item) => {
                      const height =
                        item.revenue === 0
                          ? 0
                          : Math.min(
                              100,
                              Math.max(
                                4,
                                (Math.abs(item.revenue) / maxWeeklyRevenue) *
                                  100,
                              ),
                            );

                      return (
                        <div
                          key={item.day}
                          role="listitem"
                          aria-label={`${shortDateFormat.format(item.date)}: ${currency(item.revenue)} net satış`}
                          className="flex min-w-0 flex-col items-center gap-2"
                          title={`${shortDateFormat.format(item.date)}: ${currency(item.revenue)}`}
                        >
                          <span className="hidden max-w-full truncate text-[11px] text-gray-500 sm:block">
                            {currency(item.revenue)}
                          </span>
                          <div className="relative flex h-36 w-full flex-col overflow-hidden rounded-lg bg-gray-100 px-1">
                            <div className="flex h-1/2 items-end">
                              {item.revenue > 0 && (
                                <div
                                  className="w-full rounded-t-md bg-emerald-600"
                                  style={{ height: `${height}%` }}
                                />
                              )}
                            </div>
                            <div className="absolute inset-x-0 top-1/2 z-10 border-t border-gray-400" />
                            <div className="flex h-1/2 items-start">
                              {item.revenue < 0 && (
                                <div
                                  className="w-full rounded-b-md bg-rose-500"
                                  style={{ height: `${height}%` }}
                                />
                              )}
                            </div>
                          </div>
                          <span className="text-[11px] font-medium text-gray-600 sm:text-xs">
                            {shortDateFormat.format(item.date)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-6 rounded-xl bg-gray-50 p-8 text-center text-sm text-gray-500">
                    Son 7 günde sıfırdan farklı net ciro bulunmuyor.
                  </p>
                )}
              </section>
            )}

            <section className="grid grid-cols-1 gap-6 2xl:grid-cols-[1.4fr_1fr]">
              <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
                <div className="flex items-center justify-between border-b border-gray-100 p-5">
                  <div>
                    <h2 className="font-semibold">Son satışlar</h2>
                    <p className="mt-1 text-sm text-gray-500">
                      {user.role === "CASHIER"
                        ? "Kendi son işlemlerin"
                        : "Mağazadaki son işlemler"}
                    </p>
                  </div>
                  <Link
                    href="/sales/history"
                    className="flex items-center gap-1 text-sm text-blue-700 hover:text-blue-900"
                  >
                    Tümünü gör
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>

                {recentSales.length === 0 ? (
                  <p className="p-8 text-center text-sm text-gray-500">
                    Henüz satış kaydı bulunmuyor.
                  </p>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {recentSales.map((sale) => (
                      <Link
                        key={sale.id}
                        href={`/sales/history/${sale.id}`}
                        className="flex min-h-16 items-center justify-between gap-4 px-5 py-3 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">
                            {sale.customer?.name ?? "Perakende satış"}
                          </span>
                          <span className="mt-1 block truncate text-xs text-gray-500">
                            {sale.user.name} ·{" "}
                            {new Intl.DateTimeFormat("tr-TR", {
                              dateStyle: "short",
                              timeStyle: "short",
                            }).format(sale.createdAt)}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-sm font-semibold tabular-nums">
                            {currency(Number(sale.total))}
                          </span>
                          <span className="mt-1 block text-xs text-gray-500">
                            {sale.status === "VOIDED"
                              ? "İptal edildi"
                              : paymentMethodLabel(sale.paymentMethod)}
                          </span>
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              <section className="rounded-2xl border border-gray-200 bg-white p-5">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                    <Wallet size={19} aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="font-semibold">Kasa durumu</h2>
                    <p className="mt-1 text-sm text-gray-500">
                      {openCashSession ? "Açık kasa" : "Kapalı"}
                    </p>
                  </div>
                </div>
                {openCashSession ? (
                  <div className="mt-5 rounded-xl bg-blue-50 p-4">
                    <p className="text-xs font-medium text-blue-800">
                      Açılış nakdi
                    </p>
                    <p className="mt-1 text-xl font-bold tabular-nums text-blue-950">
                      {currency(Number(openCashSession.openingAmount))}
                    </p>
                  </div>
                ) : (
                  <p className="mt-5 rounded-xl bg-gray-50 p-4 text-sm text-gray-600">
                    Şu anda açık kasa oturumu bulunmuyor.
                  </p>
                )}
                <Link
                  href="/cash"
                  className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  Kasa işlemlerine git
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </section>
            </section>

            {/* HIZLI İŞLEMLER */}
        <section
          id="hizli-islemler"
          className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6"
        >
          <h2 className="font-semibold">Hızlı işlemler</h2>

          <p className="mt-1 text-sm text-gray-500">
            Sık kullandığın işlemlere kolayca ulaş.
          </p>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Yalnızca OWNER ve MANAGER ürün ekleyebilir */}
            {(user.role === "OWNER" ||
              user.role === "MANAGER") && (
              <Link
                href="/products/new"
                className="flex min-h-24 flex-col justify-between rounded-xl bg-emerald-700 p-4 text-white transition hover:bg-emerald-800"
              >
                <PackagePlus size={21} aria-hidden="true" />

                <span className="text-sm font-semibold">
                  Yeni ürün ekle →
                </span>
              </Link>
            )}

            {/* Ürün listesi */}
            <Link
              href="/products"
              className="flex min-h-24 flex-col justify-between rounded-xl border border-gray-200 p-4 transition hover:bg-gray-50"
            >
              <Package
                size={21}
                className="text-emerald-700"
                aria-hidden="true"
              />

              <span className="text-sm font-semibold">
                Ürün listesini görüntüle →
              </span>
            </Link>

            {/* Satış ekranı */}
            <Link
              href="/sales"
              className="flex min-h-24 flex-col justify-between rounded-xl border border-gray-200 p-4 transition hover:border-emerald-200 hover:bg-emerald-50"
            >
              <ShoppingCart
                size={21}
                className="text-emerald-700"
                aria-hidden="true"
              />

              <span className="text-sm font-semibold">
                Yeni satış yap →
              </span>
            </Link>

            {/* Satış geçmişi */}
            <Link
              href="/sales/history"
              className="flex min-h-24 flex-col justify-between rounded-xl border border-gray-200 p-4 transition hover:border-emerald-200 hover:bg-emerald-50"
            >
              <History
                size={21}
                className="text-emerald-700"
                aria-hidden="true"
              />

              <span className="text-sm font-semibold">
                Satış geçmişini görüntüle →
              </span>
            </Link>

            {/* Yalnızca OWNER ve MANAGER raporları görüntüleyebilir */}
            {(user.role === "OWNER" ||
              user.role === "MANAGER") && (
              <Link
                href="/reports"
                className="flex min-h-24 flex-col justify-between rounded-xl border border-gray-200 p-4 transition hover:border-emerald-200 hover:bg-emerald-50"
              >
                <ChartNoAxesCombined
                  size={21}
                  className="text-emerald-700"
                  aria-hidden="true"
                />

                <span className="text-sm font-semibold">
                  Satış raporlarını görüntüle →
                </span>
              </Link>
            )}
          </div>
        </section>


            {/* SON GÜNCELLENEN ÜRÜNLER VE KRİTİK STOKLAR */}
            <div className="grid grid-cols-1 gap-6 2xl:grid-cols-[1.2fr_1fr]">

              {/* SON GÜNCELLENEN ÜRÜNLER */}
              <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
                <div className="flex items-center justify-between border-b border-gray-100 p-5">
                  <div>
                    <h2 className="font-semibold">
                      Son güncellenen ürünler
                    </h2>
                    <p className="mt-1 text-sm text-gray-500">
                      Veritabanındaki son beş ürün
                    </p>
                  </div>

                  <Link
                    href="/products"
                    className="flex items-center gap-1 text-sm text-emerald-700 hover:text-emerald-900"
                  >
                    Tümünü gör
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>

                {recentProducts.length === 0 ? (
                  <div className="p-8 text-center">
                    <Package
                      size={32}
                      className="mx-auto text-gray-400"
                      aria-hidden="true"
                    />

                    <p className="mt-3 text-sm font-medium">
                      Henüz ürün eklenmemiş
                    </p>
                    <p className="mt-1 text-sm text-gray-500">
                      İlk ürününü ekleyerek başlayabilirsin.
                    </p>

                    <Link
                      href="/products/new"
                      className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
                    >
                      <PackagePlus size={17} aria-hidden="true" />
                      Ürün ekle
                    </Link>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {recentProducts.map((product) => (
                      <div
                        key={product.id}
                        className="flex items-center justify-between gap-4 px-5 py-4"
                      >
                        <div className="min-w-0">
                          <Link
                            href={`/products/${product.id}`}
                            className="block truncate text-sm font-semibold text-gray-900 transition hover:text-emerald-700"
                          >
                            {product.name}
                          </Link>

                          <p className="mt-1 text-xs text-gray-500">
                            {product.category?.name ?? "Kategorisiz"}
                            {!product.active ? " · Pasif" : ""}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="text-sm font-semibold">
                            {currencyFormat.format(
                              Number(product.salePrice),
                            )}
                          </p>

                          <p className="mt-1 text-xs text-gray-500">
                            Stok:{" "}
                            {quantityFormat.format(
                              Number(product.inventory?.quantity ?? 0),
                            )}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* KRİTİK STOKLAR */}
              <section className="rounded-2xl border border-gray-200 bg-white">
                <div className="flex items-center justify-between border-b border-gray-100 p-5">
                  <div>
                    <h2 className="font-semibold">
                      Kritik stoklar
                    </h2>
                    <p className="mt-1 text-sm text-gray-500">
                      {lowStock.length === 0
                        ? "Minimum stok seviyesinin altına düşen ürün yok."
                        : `${lowStock.length} ürün minimum seviyesinde veya altında${lowStock.length > 8 ? ` · İlk 8 ürün gösteriliyor` : ""}`}
                    </p>
                  </div>

                  <CircleAlert
                    size={20}
                    className="text-amber-600"
                    aria-hidden="true"
                  />
                </div>

                {lowStock.length === 0 ? (
                  <div className="p-8 text-center">
                    <Boxes
                      size={30}
                      className="mx-auto text-emerald-600"
                      aria-hidden="true"
                    />

                    <p className="mt-3 text-sm font-medium">
                      Kritik stok bulunmuyor
                    </p>
                    <p className="mt-1 text-sm text-gray-500">
                      Kayıtlı stoklar minimum seviyenin üzerinde.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100 px-5">
                    {lowStock.slice(0, 8).map((record) => (
                      <div
                        key={record.product.id}
                        className="flex items-center justify-between gap-3 py-4"
                      >
                        <div className="min-w-0">
                          <Link
                            href={`/products/${record.product.id}`}
                            className="block truncate text-sm font-semibold text-gray-900 transition hover:text-emerald-700"
                          >
                            {record.product.name}
                          </Link>

                          <p className="mt-1 text-xs text-gray-500">
                            {record.product.category?.name ?? "Kategorisiz"}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="text-sm font-semibold text-amber-700">
                            {quantityFormat.format(
                              Number(record.quantity),
                            )}
                          </p>

                          <p className="mt-1 text-xs text-gray-400">
                            Min.{" "}
                            {quantityFormat.format(
                              Number(record.product.minStock),
                            )}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <Link
                  href="/products"
                  className="flex items-center justify-center gap-2 border-t border-gray-100 p-4 text-sm font-medium text-emerald-700 hover:bg-gray-50"
                >
                  Ürün yönetimine git
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </section>
            </div>

            {/* ALT BİLGİ */}
            <footer className="border-t border-gray-200 py-5 text-xs text-gray-400">
              © {new Date().getFullYear()} Akıllı Bakkal
              {" · "}
              İşletme yönetimi
            </footer>
          </div>
      </section>
    </main>
  );
}
