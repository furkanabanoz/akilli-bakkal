import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";
import { istanbulDateKey } from "./time";
import { forecastDailyFlow, forecastFlowHorizon } from "./forecast";
import { buildDenseDailyTotals, detectExpenseSpike } from "./anomalies";
import { allocateCustomerDebt, businessDay } from "@/lib/customer-credit";
import { reviewSupplierObligations } from "./supplier-due";
import Decimal from "decimal.js";
import { calculateLiquidityScenario, summarizeFixedBudgets, assessBudgetCoverage } from "./finance-budget";

export async function reviewOverdueCustomers(storeId: string, now: Date) {
  const maximumAccounts = 100;
  const maximumEntries = 500;
  const customers = await prisma.$transaction(async tx => {
    const readPage = (cursor?: string) => tx.customer.findMany({
    where: { storeId, balance: { gt: 0 } },
    orderBy: { id: "asc" },
    take: maximumAccounts,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true, name: true, balance: true,
      ledgerEntries: {
        where: { storeId }, take: maximumEntries + 1,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { amount: true, saleId: true, type: true, dueOn: true },
      },
    },
    });
    const rows: Awaited<ReturnType<typeof readPage>> = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await readPage(cursor);
      rows.push(...page);
      if (page.length < maximumAccounts) break;
      cursor = page[page.length - 1].id;
    }
    return rows;
  }, { isolationLevel: "RepeatableRead", timeout: 30000 });
  let excluded = 0;
  const schedule: { dueOn: Date; remaining: Decimal }[] = [];
  const today = businessDay(now);
  const aging = { current: new Decimal(0), days30: new Decimal(0), days60: new Decimal(0), days90: new Decimal(0), older: new Decimal(0), unclassified: new Decimal(0) };
  const results = customers.flatMap(customer => {
    if (customer.ledgerEntries.length > maximumEntries) {
      excluded += 1;
      aging.unclassified = aging.unclassified.plus(customer.balance.toString());
      return [];
    }
    const entries = customer.ledgerEntries.map(entry => ({ ...entry, amount: entry.amount.toString() }));
    const dated = allocateCustomerDebt(entries, customer.balance.toString()).invoices
      .flatMap(row => row.dueOn && row.remaining.gt(0) ? [{ ...row, dueOn: row.dueOn }] : []);
    schedule.push(...dated);
    let classified = new Decimal(0);
    for (const row of dated) {
      const days = Math.floor((+today - +row.dueOn) / 86400000);
      const bucket = days < 0 ? "current" : days <= 30 ? "days30" : days <= 60 ? "days60" : days <= 90 ? "days90" : "older";
      aging[bucket] = aging[bucket].plus(row.remaining);
      classified = classified.plus(row.remaining);
    }
    aging.unclassified = aging.unclassified.plus(Decimal.max(0, new Decimal(customer.balance.toString()).minus(classified)));
    const overdue = dated.filter(row => row.dueOn < today).reduce((sum, row) => sum.plus(row.remaining), new Decimal(0));
    return overdue.gt(0) ? [{ id: customer.id, name: customer.name, overdue }] : [];
  });
  return {
    results: results.sort((a, b) => b.overdue.cmp(a.overdue)),
    reviewed: customers.length - excluded,
    excluded,
    limited: false,
    schedule,
    aging,
  };
}

export async function getOperatingLiquidity(storeId: string, now: Date, drawer: string | null, detailed = false, supplierDetails = false) {
  const today = businessDay(now);
  const [accounts, payables, receivables, recurring] = await Promise.all([
    prisma.$queryRaw<{ code: string; amount: string }[]>`
      SELECT a.code, SUM(l.debit-l.credit)::text AS amount
      FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."journalEntryId"
      JOIN "ChartOfAccount" a ON a.id=l."accountId"
      JOIN "Store" s ON s.id=j."storeId" AND s."accountingStatus"='ACTIVE'
      WHERE j."storeId"=${storeId} AND a."storeId"=${storeId} AND j.status='POSTED'
        AND j."postedAt"<=${now} AND a.code IN ('100','102','108')
      GROUP BY a.code
    `,
    reviewSupplierObligations(storeId, now, supplierDetails),
    detailed ? reviewOverdueCustomers(storeId, now) : null,
    detailed ? prisma.$queryRaw<{ month: string; planned: string; spent: string }[]>`
      SELECT b.month, b.amount::text AS planned,
        COALESCE(e.spent,0)::text AS spent
      FROM "ExpenseBudget" b LEFT JOIN LATERAL (
        SELECT SUM(x.amount) AS spent FROM "Expense" x
        WHERE x."storeId"=b."storeId" AND x."categoryId"=b."categoryId"
          AND x."createdAt">=(to_date(b.month||'-01','YYYY-MM-DD')::timestamp - interval '3 hours')
          AND x."createdAt"<=${now}
          AND x."createdAt"<(to_date(b.month||'-01','YYYY-MM-DD')::timestamp + interval '1 month' - interval '3 hours')
      ) e ON true
      WHERE b."storeId"=${storeId} AND b.fixed AND b.recurring
        AND b.month BETWEEN to_char(${today}::timestamp,'YYYY-MM') AND to_char(${new Date(+today + 30 * 86400000)}::timestamp,'YYYY-MM')
      ` : [],
  ]);
  const balance = (code: string) => {
    const row = accounts.find(account => account.code === code);
    return row ? new Decimal(row.amount) : null;
  };
  const bookedCash = balance("100");
  const bank = balance("102");
  const pos = balance("108");
  const cash = bookedCash ?? (drawer === null ? null : new Decimal(drawer));
  const available = cash === null && bank === null ? null : (cash ?? new Decimal(0)).plus(bank ?? 0);
  const verified = payables.accounts.filter(account => account.consistent);
  const horizons = ([7, 15, 30] as const).map(days => {
    const end = new Date(+today + days * 86400000);
    const endDate = end.toISOString().slice(0, 10);
    const outgoing = verified.reduce((sum, account) => account.schedule
      .filter(row => row.date <= endDate).reduce((total, row) => total.plus(row.amount), sum.plus(account.overdue.toString())), new Decimal(0));
    const incoming = receivables?.schedule.filter(row => row.dueOn <= end)
      .reduce((sum, row) => sum.plus(row.remaining), new Decimal(0)) ?? null;
    const budgets = detailed ? summarizeFixedBudgets(
      recurring, today.toISOString().slice(0, 7), endDate.slice(0, 7),
    ) : null;
    const budgetCoverage = assessBudgetCoverage(
      recurring, today.toISOString().slice(0, 7), endDate.slice(0, 7),
    );
    const expenses = detailed && budgetCoverage.complete
      ? budgets?.total ?? null : null;

    return { days, outgoing, incoming, expenses, budgets, budgetCoverage,
      ...calculateLiquidityScenario(available, outgoing, incoming, expenses) };
  });
  return { available, bookedCash, bank, pos, payables, horizons,
    incomplete: payables.limited || verified.length !== payables.accounts.length || verified.some(account => account.undated.gt(0)) };
}

export async function getTradeExposure(storeId: string) {
  const [customers, suppliers, limits] = await prisma.$transaction([
    prisma.customer.aggregate({ where: { storeId, balance: { gt: 0 } }, _count: true, _sum: { balance: true } }),
    prisma.supplier.aggregate({ where: { storeId, balance: { gt: 0 } }, _count: true, _sum: { balance: true } }),
    prisma.$queryRaw<{ approaching: number; exceeded: number; assessed: number }[]>`
      SELECT COUNT(*) FILTER (WHERE balance BETWEEN "creditLimit" * 0.9 AND "creditLimit")::int AS approaching,
             COUNT(*) FILTER (WHERE balance > "creditLimit")::int AS exceeded,
             COUNT(*)::int AS assessed
      FROM "Customer"
      WHERE "storeId" = ${storeId} AND active AND "creditLimit" IS NOT NULL
        AND balance > 0
    `,
  ], { isolationLevel: "RepeatableRead" });
  const { assessed, ...creditLimits } = limits[0];
  return { customers, suppliers, limits: creditLimits, assessed };
}

export async function getOpenCashEstimate(storeId: string) {
  return prisma.$transaction(async (tx) => {
    const session = await tx.cashSession.findFirst({
      where: { storeId, closedAt: null },
      orderBy: { openedAt: "desc" },
      select: { id: true, openingAmount: true },
    });
    if (!session) return null;
    const movements = await tx.cashMovement.aggregate({
      where: { storeId, cashSessionId: session.id, method: "CASH" },
      _sum: { amount: true },
    });
    return session.openingAmount.plus(movements._sum.amount ?? new Prisma.Decimal(0));
  }, { isolationLevel: "RepeatableRead" });
}

export async function getCashFlowForecast(storeId: string, now: Date) {
  const range = assistantPeriod("30", now);
  const start = new Date(+range.to - 90 * 86_400_000);
  const [history, movements] = await prisma.$transaction([
    prisma.cashMovement.aggregate({
      where: { storeId, method: "CASH" },
      _min: { createdAt: true },
    }),
    prisma.$queryRaw<{ day: string; total: string }[]>`
      SELECT ("createdAt" + interval '3 hours')::date::text AS day,
             SUM(amount)::text AS total
      FROM "CashMovement"
      WHERE "storeId" = ${storeId} AND method = 'CASH'
        AND "createdAt" >= ${start} AND "createdAt" < ${range.to}
      GROUP BY 1
    `,
  ], { isolationLevel: "RepeatableRead" });
  const first = history._min.createdAt;
  if (!first) return null;
  const series = new Map(movements.map(row => [row.day, row.total]));
  const values: string[] = [];
  for (let timestamp = +start; timestamp < +range.to; timestamp += 86_400_000) {
    if (timestamp <= +first) continue;
    const day = istanbulDateKey(new Date(timestamp));
    values.push(series.get(day) ?? "0");
  }
  const recent = values.slice(-30);
  const forecast = forecastDailyFlow(recent);
  return forecast ? { ...forecast, to: range.to, from: new Date(+range.to - recent.length * 86_400_000),
    scenarios: ([7, 15, 30] as const).map(days => ({ days, result: forecastFlowHorizon(values, days) })),
  } : null;
}

export async function getExpenseAnomaly(storeId: string, now: Date) {
  const range = assistantPeriod("30", now);
  const rows = await prisma.$queryRaw<{ day: string; total: string }[]>`
    SELECT to_char("createdAt" + interval '3 hours', 'YYYY-MM-DD') AS day, SUM(amount)::text AS total
    FROM "Expense"
    WHERE "storeId" = ${storeId} AND "createdAt" >= ${range.from} AND "createdAt" < ${range.to}
    GROUP BY 1 ORDER BY 1
  `;
  const yesterday = istanbulDateKey(new Date(+range.to - 1));
  const observed = rows.find(row => row.day === yesterday);
  if (!observed || rows.length < 2) return null;

  // Do not assume that days before the first recorded expense
  // belong to a complete observation period.
  const firstDay = new Date(rows[0].day + "T00:00:00Z");
  firstDay.setUTCDate(firstDay.getUTCDate() + 1);

  const history = buildDenseDailyTotals(
    rows,
    firstDay.toISOString().slice(0, 10),
    yesterday,
  );

  return history ? detectExpenseSpike(history, observed.total) : null;
}
