import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";
import { forecastDailyFlow } from "./forecast";
import { detectExpenseIncrease } from "./anomalies";

export async function getTradeExposure(storeId: string) {
  const [customers, suppliers, limits] = await prisma.$transaction([
    prisma.customer.aggregate({ where: { storeId, balance: { gt: 0 } }, _count: true, _sum: { balance: true } }),
    prisma.supplier.aggregate({ where: { storeId, balance: { gt: 0 } }, _count: true, _sum: { balance: true } }),
    prisma.$queryRaw<{ approaching: number; exceeded: number }[]>`
      SELECT COUNT(*) FILTER (WHERE balance <= "creditLimit")::int AS approaching,
             COUNT(*) FILTER (WHERE balance > "creditLimit")::int AS exceeded
      FROM "Customer"
      WHERE "storeId" = ${storeId} AND active AND "creditLimit" IS NOT NULL
        AND balance > 0 AND balance >= "creditLimit" * 0.9
    `,
  ], { isolationLevel: "RepeatableRead" });
  return { customers, suppliers, limits: limits[0] };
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
        AND "createdAt" >= ${range.from} AND "createdAt" < ${range.to}
      GROUP BY 1
    `,
  ], { isolationLevel: "RepeatableRead" });
  const first = history._min.createdAt;
  if (!first) return null;
  const series = new Map(movements.map(row => [row.day, row.total]));
  const values = [];
  for (let timestamp = +range.from; timestamp < +range.to; timestamp += 86_400_000) {
    if (timestamp <= +first) continue;
    const day = new Date(timestamp + 10_800_000).toISOString().slice(0, 10);
    values.push(series.get(day) ?? "0");
  }
  const forecast = forecastDailyFlow(values);
  return forecast ? { ...forecast, to: range.to, from: new Date(+range.to - values.length * 86_400_000) } : null;
}

export async function getExpenseAnomaly(storeId: string, now: Date) {
  const range = assistantPeriod("30", now);
  const rows = await prisma.$queryRaw<{ day: string; total: string }[]>`
    SELECT to_char("createdAt" + interval '3 hours', 'YYYY-MM-DD') AS day, SUM(amount)::text AS total
    FROM "Expense"
    WHERE "storeId" = ${storeId} AND "createdAt" >= ${range.from} AND "createdAt" < ${range.to}
    GROUP BY 1 ORDER BY 1
  `;
  const yesterday = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(new Date(+range.to - 1));
  const observed = rows.find(row => row.day === yesterday);
  return observed ? detectExpenseIncrease(rows.filter(row => row.day < yesterday).map(row => row.total), observed.total) : null;
}
