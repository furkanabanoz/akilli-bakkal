import { istanbulDateKey, istanbulDayStart, addCalendarDays } from "@/lib/smart-assistant/time";
import { getFinancialSalesTotals } from "@/lib/accounting/report-totals";
import Link from "next/link";
import { ArrowLeft, ChartNoAxesCombined } from "lucide-react";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import ReportDashboard from "./report-dashboard";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 100;
const MAX_RANGE_DAYS = 366;

type Props = {
  searchParams: Promise<{
    from?: string | string[];
    to?: string | string[];
    page?: string | string[];
  }>;
};

type ProductAggregate = {
  productId: string;
  productName: string;
  quantity: Prisma.Decimal;
  revenue: Prisma.Decimal;
  grossProfit: Prisma.Decimal;
  netSales: Prisma.Decimal;
  costOfGoods: Prisma.Decimal;
  itemCount: number;
  unknownCostCount: number;
};

type PaymentAggregate = {
  method: "CASH" | "CARD" | "CREDIT" | "MIXED";
  amount: Prisma.Decimal;
  count: number;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function parseDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? null
    : date;
}

function parsePage(value: string) {
  if (!/^[1-9]\d{0,5}$/.test(value)) return 1;
  return Number(value);
}

export default async function ReportsPage({ searchParams }: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/reports");
  const params = await searchParams;
  const today = istanbulDateKey(new Date());
  const monthStart = `${today.slice(0, 7)}-01`;
  const requestedFrom = first(params.from);
  const requestedTo = first(params.to);
  const requestedPage = parsePage(first(params.page));
  let fromDate = parseDate(requestedFrom) ?? parseDate(monthStart)!;
  let toDate = parseDate(requestedTo) ?? parseDate(today)!;
  if (fromDate > toDate) [fromDate, toDate] = [toDate, fromDate];
  if ((toDate.getTime() - fromDate.getTime()) / 86_400_000 >= MAX_RANGE_DAYS) {
    fromDate = new Date(toDate.getTime() - (MAX_RANGE_DAYS - 1) * 86_400_000);
  }
  const startInclusive = istanbulDayStart(fromDate.toISOString().slice(0, 10));
  const endExclusive = istanbulDayStart(addCalendarDays(toDate.toISOString().slice(0, 10), 1));
  const dateWhere = { gte: startInclusive, lt: endExclusive };
  const dateRange = { storeId: user.storeId, createdAt: dateWhere };
  const [salesCount, completedSalesCount] = await Promise.all([
    prisma.sale.count({ where: dateRange }),
    prisma.sale.count({
      where: { ...dateRange, status: { not: "VOIDED" } },
    }),
  ]);
  const totalPages = Math.max(1, Math.ceil(salesCount / PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);

  const [sales, inventory, salesSummary, returnsSummary, expensesSummary, expensesByCategory, cashByMethod, salesByMethod, returnsByMethod, productSales, productReturns] =
    await Promise.all([
      prisma.sale.findMany({
        where: dateRange,
        include: {
          user: { select: { name: true } },
          items: {
            select: {
              productName: true,
              quantity: true,
              lineTotal: true,
              unitCost: true,
            },
          },
          returns: { select: { total: true } },
          payments: { select: { method: true, amount: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      prisma.product.findMany({
        where: { storeId: user.storeId, active: true },
        select: {
          name: true,
          purchasePrice: true,
          minStock: true,
          inventory: {
            select: {
              quantity: true,
              averageCost: true,
              inventoryValue: true,
            },
          },
        },
      }),
      prisma.sale.aggregate({
        where: dateRange,
        _sum: { total: true, subtotal: true, discountTotal: true },
      }),
      prisma.saleReturn.aggregate({
        where: {
          ...dateRange,
        },
        _sum: { total: true },
      }),
      prisma.expense.aggregate({
        where: dateRange,
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.expense.groupBy({
        by: ["categoryId"],
        where: dateRange,
        _sum: { amount: true },
        orderBy: { categoryId: "asc" },
      }),
      prisma.cashMovement.groupBy({
        by: ["method"],
        where: { storeId: user.storeId, createdAt: dateWhere },
        _sum: { amount: true },
        orderBy: { method: "asc" },
      }),
      prisma.$queryRaw<PaymentAggregate[]>`
        SELECT
          sp."method" AS "method",
          COALESCE(SUM(sp."amount"), 0) AS "amount",
          COUNT(DISTINCT sp."saleId")::INTEGER AS "count"
        FROM "SalePayment" sp
        JOIN "Sale" s ON s."id" = sp."saleId"
        WHERE sp."storeId" = ${user.storeId}
          AND s."createdAt" >= ${startInclusive}
          AND s."createdAt" < ${endExclusive}
        GROUP BY sp."method"
      `,
      prisma.saleReturnPayment.groupBy({
        by: ["method"],
        where: {
          storeId: user.storeId,
          saleReturn: {
            is: {
              createdAt: dateWhere,
                    },
          },
        },
        _sum: { amount: true },
      }),
      prisma.$queryRaw<ProductAggregate[]>`
        SELECT
          si."productId" AS "productId",
          MAX(si."productName") AS "productName",
          COALESCE(SUM(si."quantity"), 0) AS "quantity",
          COALESCE(SUM(si."lineTotal"), 0) AS "revenue",
          COALESCE(SUM(si."lineTotal" * 100 / (100 + si."vatRate")), 0) AS "netSales",
          COALESCE(SUM((CASE WHEN COALESCE(si."costAmount", si."unitCost" * si."quantity") >= 0 THEN COALESCE(si."costAmount", si."unitCost" * si."quantity") ELSE NULL END)), 0) AS "costOfGoods",
          COALESCE(SUM(CASE
            WHEN (CASE WHEN COALESCE(si."costAmount", si."unitCost" * si."quantity") >= 0 THEN COALESCE(si."costAmount", si."unitCost" * si."quantity") ELSE NULL END) >= 0
            THEN
              si."lineTotal" * 100 / (100 + si."vatRate")
              - (CASE WHEN COALESCE(
                  si."costAmount",
                  si."unitCost" * si."quantity"
                ) >= 0 THEN COALESCE(
                  si."costAmount",
                  si."unitCost" * si."quantity"
                ) ELSE NULL END)
            ELSE 0
          END), 0) AS "grossProfit",
          COUNT(*)::INTEGER AS "itemCount",
          COALESCE(SUM(CASE WHEN (CASE WHEN COALESCE(si."costAmount", si."unitCost" * si."quantity") >= 0 THEN COALESCE(si."costAmount", si."unitCost" * si."quantity") ELSE NULL END) IS NULL THEN 1 ELSE 0 END), 0)::INTEGER AS "unknownCostCount"
        FROM "SaleItem" si
        JOIN "Sale" s ON s."id" = si."saleId"
        WHERE s."storeId" = ${user.storeId}
          AND s."createdAt" >= ${startInclusive}
          AND s."createdAt" < ${endExclusive}
        GROUP BY si."productId"
      `,
      prisma.$queryRaw<ProductAggregate[]>`
        SELECT
          si."productId" AS "productId",
          MAX(si."productName") AS "productName",
          COALESCE(SUM(sri."quantity"), 0) AS "quantity",
          COALESCE(SUM(sri."lineTotal"), 0) AS "revenue",
          COALESCE(SUM(sri."lineTotal" * 100 / (100 + si."vatRate")), 0) AS "netSales",
          COALESCE(SUM((CASE WHEN COALESCE(
            sri."costAmount",
            si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0),
            si."unitCost" * sri."quantity"
          ) >= 0 THEN COALESCE(
            sri."costAmount",
            si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0),
            si."unitCost" * sri."quantity"
          ) ELSE NULL END)), 0) AS "costOfGoods",
          COALESCE(SUM(CASE
            WHEN (CASE WHEN COALESCE(sri."costAmount", si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0), si."unitCost" * sri."quantity") >= 0 THEN COALESCE(sri."costAmount", si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0), si."unitCost" * sri."quantity") ELSE NULL END) >= 0
            THEN
              sri."lineTotal" * 100 / (100 + si."vatRate")
              - (CASE WHEN COALESCE(
                  sri."costAmount",
                  si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0),
                  si."unitCost" * sri."quantity"
                ) >= 0 THEN COALESCE(
                  sri."costAmount",
                  si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0),
                  si."unitCost" * sri."quantity"
                ) ELSE NULL END)
            ELSE 0
          END), 0) AS "grossProfit",
          COUNT(*)::INTEGER AS "itemCount",
          COALESCE(SUM(CASE WHEN (CASE WHEN COALESCE(sri."costAmount", si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0), si."unitCost" * sri."quantity") >= 0 THEN COALESCE(sri."costAmount", si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0), si."unitCost" * sri."quantity") ELSE NULL END) IS NULL THEN 1 ELSE 0 END), 0)::INTEGER AS "unknownCostCount"
        FROM "SaleReturnItem" sri
        JOIN "SaleReturn" sr ON sr."id" = sri."returnId"
        JOIN "SaleItem" si ON si."id" = sri."saleItemId"
        JOIN "Sale" s ON s."id" = sr."saleId" AND si."saleId" = s."id"
        WHERE sr."storeId" = ${user.storeId}
          AND s."storeId" = ${user.storeId}
          AND sr."createdAt" >= ${startInclusive}
          AND sr."createdAt" < ${endExclusive}
        GROUP BY si."productId"
      `,
    ]);

  const categoryIds = expensesByCategory.map((row) => row.categoryId);
  const categories = await prisma.expenseCategory.findMany({
    where: { storeId: user.storeId, id: { in: categoryIds } },
    select: { id: true, name: true },
  });
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  const expensePerformance = expensesByCategory.map((row) => ({
    category: categoryNames.get(row.categoryId) || "Arşivlenmiş kategori",
    amount: Number(row._sum.amount ?? 0),
  }));
  const performance = new Map<string, {
    productId: string;
    productName: string;
    quantity: number;
    revenue: number;
    grossProfit: number;
    itemCount: number;
    unknownCostCount: number;
  }>();
  for (const row of productSales) {
    performance.set(row.productId, {
      productId: row.productId,
      productName: row.productName,
      quantity: Number(row.quantity),
      revenue: Number(row.revenue),
      grossProfit: Number(row.grossProfit),
      itemCount: row.itemCount,
      unknownCostCount: row.unknownCostCount,
    });
  }
  for (const row of productReturns) {
    const current = performance.get(row.productId) ?? {
      productId: row.productId,
      productName: row.productName,
      quantity: 0,
      revenue: 0,
      grossProfit: 0,
      itemCount: 0,
      unknownCostCount: 0,
    };
    current.quantity -= Number(row.quantity);
    current.revenue -= Number(row.revenue);
    current.grossProfit -= Number(row.grossProfit);
    current.itemCount -= row.itemCount;
    current.unknownCostCount += row.unknownCostCount;
    performance.set(row.productId, current);
  }
  const productPerformance = [...performance.values()]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 100);
  const inventoryReport = inventory.map((product) => ({
    productName: product.name,
    quantity: Number(product.inventory?.quantity ?? 0),
    purchasePrice: Number(product.purchasePrice),
    inventoryValue: product.inventory?.inventoryValue != null
      ? Number(product.inventory.inventoryValue)
      : null,
    valuationMismatch:
      (product.inventory?.averageCost != null) !==
      (product.inventory?.inventoryValue != null),
    minStock: Number(product.minStock),
  }));
  const cashTotals = cashByMethod.map((row) => ({
    method: row.method || "OTHER",
    amount: Number(row._sum.amount ?? 0),
  }));
  const returnedByMethod = new Map(
    returnsByMethod
      .filter((row) => row.method !== "MIXED")
      .map((row) => [row.method, Number(row._sum.amount ?? 0)]),
  );
  const salesByPaymentMethod = new Map(
    salesByMethod
      .filter((row) => row.method !== "MIXED")
      .map((row) => [row.method, row]),
  );
  const paymentMethods = new Set<"CASH" | "CARD" | "CREDIT">();
  for (const method of [
    ...salesByPaymentMethod.keys(),
    ...returnedByMethod.keys(),
  ]) {
    if (method !== "MIXED") paymentMethods.add(method);
  }
  const paymentTotals = [...paymentMethods].map((method) => {
    const sale = salesByPaymentMethod.get(method);
    return {
      method,
      amount: Number(sale?.amount ?? 0) - (returnedByMethod.get(method) ?? 0),
      count: sale?.count ?? 0,
    };
  });
  const salesReport = sales.map((sale) => ({
    id: sale.id,
    createdAt: sale.createdAt.toISOString(),
    total: Number(sale.total),
    returnedTotal: sale.returns.reduce((sum, entry) => sum + Number(entry.total), 0),
    paymentMethod: sale.paymentMethod,
    payments: sale.payments.map((payment) => ({
      method: payment.method,
      amount: Number(payment.amount),
    })),
    status: sale.status,
    cashier: sale.user.name,
    items: sale.items.map((item) => ({
      productName: item.productName,
      quantity: Number(item.quantity),
      lineTotal: Number(item.lineTotal),
      unitCost: item.unitCost === null ? null : Number(item.unitCost),
    })),
  }));
  const totalRevenue = Number(salesSummary._sum.total ?? 0) - Number(returnsSummary._sum.total ?? 0);
  const totalGrossSales = Number(salesSummary._sum.subtotal ?? 0);
  const totalDiscount = Number(salesSummary._sum.discountTotal ?? 0);
  const totalExpenses = Number(expensesSummary._sum.amount ?? 0);
  const financialTotals = await prisma.$transaction(
    (tx) => getFinancialSalesTotals(
      tx,
      user.storeId,
      startInclusive,
      endExclusive,
    ),
    { isolationLevel: "RepeatableRead" },
  );

  const knownGrossProfit = Number(financialTotals.grossProfit);
  const unknownCostCount = financialTotals.unknownCostCount;
  const totalNetSales = Number(financialTotals.netSales);
  const totalCostOfGoods = Number(financialTotals.costOfGoods);

  const grossMargin =
    unknownCostCount === 0 && totalNetSales > 0
      ? (knownGrossProfit / totalNetSales) * 100
      : null;
  const exportUrl = (type: "activity" | "cash" | "products" | "financial") =>
    `/reports/export?type=${type}&from=${fromDate.toISOString().slice(0, 10)}&to=${toDate.toISOString().slice(0, 10)}`;
  const todayUrl = `/reports?from=${today}&to=${today}`;
  const monthUrl = `/reports?from=${monthStart}&to=${today}`;
  

  return (
    <main data-ui-page="finance" className="min-w-0 tabular-nums bg-background text-foreground [overflow-wrap:anywhere] [&_input]:max-w-full [&_select]:max-w-full [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-emerald-700 min-h-screen p-4 sm:p-5">
      <div className="mx-auto max-w-[1500px] space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
              <ChartNoAxesCombined size={24} />
            </span>
            <div>
              <h1 className="text-2xl font-bold sm:text-2xl">Satış ve İşletme Raporları</h1>
              <p className="mt-1 text-sm text-gray-600">Günlük ve aylık satış, kâr, gider, kasa ve ürün performansı</p>
            </div>
          </div>
          <Link href="/" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted print:hidden">
            <ArrowLeft size={17} aria-hidden="true" /> Ana sayfa
          </Link>
        </header>

        <details className="rounded-xl border border-border bg-card print:hidden">
          <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-semibold hover:bg-muted">Seçili dönemi dışa aktar</summary>
          <div className="flex flex-wrap items-center gap-2 border-t border-border p-3">
            <a href={exportUrl("activity")} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
              İşlem CSV
            </a>
            <a href={exportUrl("cash")} className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold hover:bg-gray-50">
              Kasa CSV
            </a>
            <a href={exportUrl("products")} className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold hover:bg-gray-50">
              Ürün CSV
            </a>
            <a href={exportUrl("financial")} className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold hover:bg-gray-50">
              Finansal Özet CSV
            </a>
          </div>
        </details>

        <form action="/reports" method="GET" aria-label="Rapor dönemi" className="grid items-end gap-3 sm:grid-cols-3 print:hidden rounded-xl border border-gray-200 bg-white p-4">
          <label className="text-sm font-medium">
            Başlangıç tarihi
            <input type="date" name="from" defaultValue={fromDate.toISOString().slice(0, 10)} className="mt-1 block min-w-0 w-full rounded-lg border px-3 py-2" />
          </label>
          <label className="text-sm font-medium">
            Bitiş tarihi
            <input type="date" name="to" defaultValue={toDate.toISOString().slice(0, 10)} className="mt-1 block min-w-0 w-full rounded-lg border px-3 py-2" />
          </label>
          <button className="min-h-10 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Raporu görüntüle</button>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
            <Link href={todayUrl} className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">Bugün</Link>
            <Link href={monthUrl} className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">Bu ay</Link>
            <p className="text-xs text-muted-foreground">En fazla {MAX_RANGE_DAYS} gün</p>
          </div>
        </form>

        <p className="text-sm text-gray-700">
          Seçilen dönemde <strong>{salesCount}</strong> satış kaydı · İptaller hariç{" "}
          <strong className="text-emerald-800">{completedSalesCount}</strong>
        </p>
        <ReportDashboard
          sales={salesReport}
          inventory={inventoryReport}
          products={productPerformance}
          expenses={expensePerformance}
          cashTotals={cashTotals}
          payments={paymentTotals}
          summary={{
            salesCount: salesCount,
            grossSales: totalGrossSales,
            discounts: totalDiscount,
            netRevenue: totalRevenue,
            netSales: totalNetSales,
            costOfGoods: totalCostOfGoods,
            grossMargin,
            grossProfit: knownGrossProfit,
            unknownCostCount: Math.max(0, unknownCostCount),
            expenses: totalExpenses,
            netProfit: knownGrossProfit - totalExpenses,
            expenseCount: expensesSummary._count._all,
          }}
          from={fromDate.toISOString().slice(0, 10)}
          to={toDate.toISOString().slice(0, 10)}
          page={page}
          totalPages={totalPages}
          pageUrlBase={`/reports?from=${fromDate.toISOString().slice(0, 10)}&to=${toDate.toISOString().slice(0, 10)}`}
        />
      </div>
    </main>
  );
}
