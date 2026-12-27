import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";
import { addCalendarDays, istanbulDateKey } from "./time";
import { forecastDailyFlow, forecastFlowHorizon } from "./forecast";
import { buildDenseDailyTotals, detectExpenseSpike } from "./anomalies";
import { allocateCustomerDebt, businessDay } from "@/lib/customer-credit";
import { reviewSupplierObligations } from "./supplier-due";
import Decimal from "decimal.js";
import { calculateLiquidityScenario, summarizeFixedBudgets, assessBudgetCoverage } from "./finance-budget";

export async function reviewOverdueCustomers(storeId: string, now: Date, client?: Prisma.TransactionClient, scope: "all" | "overdue" = "all") {
  const maximumAccounts = 100;
  const maximumEntries = 500;
  const today = businessDay(now);
  const read = async (tx: Prisma.TransactionClient) => {
    const readPage = (cursor?: string) => tx.customer.findMany({
      where: {
        storeId, balance: { gt: 0 },
        ...(scope === "overdue" ? { ledgerEntries: { some: { storeId, type: "CREDIT_SALE", dueOn: { lt: today } } } } : {}),
      },
      orderBy: { id: "asc" },
      take: maximumAccounts,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true, name: true, balance: true,
        ledgerEntries: {
          where: { storeId }, take: maximumEntries + 1,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true, amount: true, saleId: true, type: true, dueOn: true, productCreditReversalOfId: true },
        },
      },
    });
    const dueDates = new Map<number, Decimal>();
    const results: { id: string; name: string; overdue: Decimal }[] = [];
    const aging = { current: new Decimal(0), days30: new Decimal(0), days60: new Decimal(0), days90: new Decimal(0), older: new Decimal(0), unclassified: new Decimal(0) };
    let reviewed = 0;
    let cursor: string | undefined;
    for (;;) {
      const page = await readPage(cursor);
      reviewed += page.length;
      for (const customer of page) {
        let last = customer.ledgerEntries.at(-1);
        let more = customer.ledgerEntries.length > maximumEntries;
        while (more && last) {
          const entries = await tx.customerLedgerEntry.findMany({
            where: { storeId, customerId: customer.id },
            cursor: { id: last.id }, skip: 1, take: maximumEntries,
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { id: true, amount: true, saleId: true, type: true, dueOn: true, productCreditReversalOfId: true },
          });
          customer.ledgerEntries.push(...entries);
          more = entries.length === maximumEntries;
          last = entries.at(-1);
        }
        const entries = customer.ledgerEntries.map(entry => ({ ...entry, amount: entry.amount.toString() }));
        const { invoices } = allocateCustomerDebt(entries, customer.balance.toString());
        let classified = new Decimal(0);
        let overdue = new Decimal(0);
        for (const invoice of invoices) {
          if (!invoice.dueOn || !invoice.remaining.gt(0)) continue;
          const date = +invoice.dueOn;
          const days = Math.floor((+today - date) / 86400000);
          const bucket = days < 0 ? "current" : days <= 30 ? "days30" : days <= 60 ? "days60" : days <= 90 ? "days90" : "older";
          aging[bucket] = aging[bucket].plus(invoice.remaining);
          classified = classified.plus(invoice.remaining);
          dueDates.set(date, (dueDates.get(date) ?? new Decimal(0)).plus(invoice.remaining));
          if (days > 0) overdue = overdue.plus(invoice.remaining);
        }
        aging.unclassified = aging.unclassified.plus(Decimal.max(0, new Decimal(customer.balance.toString()).minus(classified)));
        if (overdue.gt(0)) results.push({ id: customer.id, name: customer.name, overdue });
      }
      if (page.length < maximumAccounts) break;
      cursor = page[page.length - 1].id;
    }
    return {
      results: results.sort((a, b) => b.overdue.cmp(a.overdue)), reviewed, excluded: 0, limited: false, aging,
      schedule: Array.from(dueDates, ([date, remaining]) => ({ dueOn: new Date(date), remaining })),
    };
  };
  return client ? read(client) : prisma.$transaction(read, { isolationLevel: "RepeatableRead", timeout: 30000 });
}

type LiquidityOptions = {
  payables?: Awaited<ReturnType<typeof reviewSupplierObligations>>;
  receivables?: boolean;
  client?: Prisma.TransactionClient;
};

export async function getOperatingLiquidity(storeId: string, now: Date, drawer: string | null,
  detailed = false, supplierDetails = false, options: LiquidityOptions = {},
) {
  const today = businessDay(now);
  const db = options.client ?? prisma;
  const accounts = await db.$queryRaw<{ code: string; amount: string }[]>`
      SELECT a.code, SUM(l.debit-l.credit)::text AS amount
      FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."journalEntryId"
      JOIN "ChartOfAccount" a ON a.id=l."accountId"
      JOIN "Store" s ON s.id=j."storeId" AND s."accountingStatus"='ACTIVE'
      WHERE j."storeId"=${storeId} AND a."storeId"=${storeId} AND j.status='POSTED'
        AND j."postedAt"<=${now} AND a.code IN ('100','102','108')
      GROUP BY a.code
    `;
  const payables = await (options.payables ?? reviewSupplierObligations(storeId, now, supplierDetails, options.client));
  const receivables = (options.receivables ?? detailed) ? await reviewOverdueCustomers(storeId, now, options.client) : null;
  const recurring = detailed ? await db.$queryRaw<{ month: string; planned: string; spent: string }[]>`
      SELECT b.month, b.amount::text AS planned,
        COALESCE(e.spent,0)::text AS spent
      FROM "ExpenseBudget" b LEFT JOIN LATERAL (
        SELECT SUM(x.amount) AS spent FROM "Expense" x
        WHERE x."storeId"=b."storeId" AND x."categoryId"=b."categoryId"
          AND x."createdAt">=(to_date(b.month||'-01','YYYY-MM-DD')::timestamp AT TIME ZONE 'Europe/Istanbul' AT TIME ZONE 'UTC')
          AND x."createdAt"<=${now}
          AND x."createdAt"<((to_date(b.month||'-01','YYYY-MM-DD')::timestamp + interval '1 month') AT TIME ZONE 'Europe/Istanbul' AT TIME ZONE 'UTC')
      ) e ON true
      WHERE b."storeId"=${storeId} AND b.fixed AND b.recurring
        AND b.month BETWEEN to_char(${today}::timestamp,'YYYY-MM') AND to_char(${new Date(+today + 30 * 86400000)}::timestamp,'YYYY-MM')
      ` : [];
  const balance = (code: string) => {
    const row = accounts.find(account => account.code === code);
    return row ? new Decimal(row.amount) : null;
  };
  const bookedCash = balance("100");
  const bank = balance("102");
  const pos = balance("108");
  const cash = bookedCash ?? (drawer === null ? null : new Decimal(drawer));
  const available = cash === null && bank === null ? null : (cash ?? new Decimal(0)).plus(bank ?? 0);
  const verified = payables.accounts;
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

    const projectedExpense = expenses === null ? null : summarizeFixedBudgets(
      recurring, today.toISOString().slice(0, 7), endDate.slice(0, 7), endDate,
    ).total.toDecimalPlaces(2);
    const projection = calculateLiquidityScenario(available, outgoing, incoming, projectedExpense);
    return { days, outgoing, incoming, expenses, budgets, budgetCoverage, projectedExpense, projection,
      ...calculateLiquidityScenario(available, outgoing, incoming, expenses) };
  });
  return { available, bookedCash, bank, pos, payables, horizons,
    incomplete: payables.limited || verified.some(account => !account.consistent || account.undated.gt(0)) };
}

export async function getTradeExposure(storeId: string, client?: Prisma.TransactionClient) {
  const read = async (tx: Prisma.TransactionClient) => {
    const customers = await tx.customer.aggregate({ where: { storeId, balance: { gt: 0 } }, _count: true, _sum: { balance: true } });
    const suppliers = await tx.supplier.aggregate({ where: { storeId, balance: { gt: 0 } }, _count: true, _sum: { balance: true } });
    const [limits] = await tx.$queryRaw<{ approaching: number; exceeded: number; assessed: number }[]>`
      SELECT COUNT(*) FILTER (WHERE balance BETWEEN "creditLimit" * 0.9 AND "creditLimit")::int AS approaching,
             COUNT(*) FILTER (WHERE balance > "creditLimit")::int AS exceeded,
             COUNT(*)::int AS assessed
      FROM "Customer"
      WHERE "storeId" = ${storeId} AND active AND "creditLimit" IS NOT NULL
        AND balance > 0
    `;
    const { assessed, ...creditLimits } = limits;
    return { customers, suppliers, limits: creditLimits, assessed };
  };
  return client ? read(client) : prisma.$transaction(read, { isolationLevel: "RepeatableRead" });
}

export async function getOpenCashEstimate(storeId: string, client?: Prisma.TransactionClient) {
  const read = async (tx: Prisma.TransactionClient) => {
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
  };
  return client ? read(client) : prisma.$transaction(read, { isolationLevel: "RepeatableRead" });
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
      SELECT ("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Istanbul')::date::text AS day,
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

export async function getExpenseAnomaly(storeId: string, now: Date, tx: Prisma.TransactionClient = prisma) {
  const range = assistantPeriod("30", now);
  const rows = await tx.$queryRaw<{ day: string; total: string; category: string }[]>`
    WITH daily AS (
      SELECT e."categoryId", c.name AS category,
        to_char(e."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS day,
        SUM(e.amount) AS amount
      FROM "Expense" e
      JOIN "ExpenseCategory" c ON c.id=e."categoryId" AND c."storeId"=e."storeId"
      WHERE e."storeId"=${storeId} AND e."createdAt">=${range.from} AND e."createdAt"<${range.to}
      GROUP BY 1,2,3
    )
    SELECT daily.day, daily.category, daily.amount::text AS total
    FROM daily LEFT JOIN "ExpenseBudget" budget ON budget."storeId"=${storeId}
      AND budget."categoryId"=daily."categoryId" AND budget.month=left(daily.day,7)
    WHERE budget.fixed IS DISTINCT FROM TRUE ORDER BY daily.day, daily.category
  `;
  if (!rows.length) return null;
  const firstDay = addCalendarDays(rows[0].day, 1);
  const windowStart = addCalendarDays(istanbulDateKey(now), -7);
  const categories = new Map<string, typeof rows>();
  for (const row of rows) {
    const category = categories.get(row.category) ?? [];
    category.push(row);
    categories.set(row.category, category);
  }
  const candidates = [...categories.values()].flatMap(category => category.flatMap(observed => {
    if (observed.day < windowStart) return [];
    const history = buildDenseDailyTotals(category, firstDay, observed.day);
    const spike = history && detectExpenseSpike(history, observed.total);
    return spike ? [{ ...spike, day: observed.day, category: observed.category }] : [];
  }));
  return candidates.sort((a, b) => b.actual.minus(b.baseline).cmp(a.actual.minus(a.baseline)) || b.day.localeCompare(a.day))[0] ?? null;
}
