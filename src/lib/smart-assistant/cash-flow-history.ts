import "server-only";

import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";
import { forecastFlowHorizon } from "./forecast";
import { addCalendarDays, istanbulDateKey } from "./time";

export async function getOperatingCashForecast(storeId: string, now: Date) {
  const { from, to } = assistantPeriod("90", now);
  const firstDay = istanbulDateKey(from);
  const endDay = istanbulDateKey(to);
  const [history, movements] = await prisma.$transaction([
    prisma.cashMovement.aggregate({
      where: { storeId, method: "CASH", createdAt: { lt: to } },
      _min: { createdAt: true },
    }),
    prisma.$queryRaw<{ day: string; total: string }[]>`
      SELECT (m."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Istanbul')::date::text AS day,
             SUM(m.amount)::text AS total
      FROM "CashMovement" m
      WHERE m."storeId" = ${storeId} AND m.method = 'CASH'
        AND m."createdAt" >= ${from} AND m."createdAt" < ${to}
        AND (
          m.type IN ('SALE', 'RETURN')
          OR (m.type = 'EXPENSE' AND EXISTS (
            SELECT 1 FROM "Expense" e
            WHERE e.id = m."expenseId" AND e."storeId" = m."storeId"
              AND NOT EXISTS (
                SELECT 1 FROM "ExpenseBudget" b
                WHERE b."storeId" = e."storeId" AND b."categoryId" = e."categoryId" AND b.fixed
                  AND b.month BETWEEN ${firstDay.slice(0, 7)} AND ${addCalendarDays(endDay, 30).slice(0, 7)}
              )
          ))
        )
      GROUP BY 1
    `,
  ], { isolationLevel: "RepeatableRead" });
  const first = history._min.createdAt;
  if (!first) return null;
  const firstRecordedDay = istanbulDateKey(first);
  const byDay = new Map(movements.map(row => [row.day, row.total]));
  const values: string[] = [];
  for (let day = firstDay; day < endDay; day = addCalendarDays(day, 1)) {
    if (day > firstRecordedDay) values.push(byDay.get(day) ?? "0");
  }
  return {
    observedDays: values.length,
    horizons: ([7, 15, 30] as const).map(days => ({ days, result: forecastFlowHorizon(values, days, 1) })),
  };
}
