import Decimal from "decimal.js";
import { DAY_MS, parseCalendarDay } from "./time";

export function calculateLiquidityScenario(
  available: Decimal | null,
  outgoing: Decimal,
  incoming: Decimal | null,
  expenses: Decimal | null,
) {
  const committed = available?.minus(outgoing) ?? null;
  const scenario = committed !== null && incoming !== null
    ? committed.plus(incoming) : null;
  const conservative = scenario !== null && expenses !== null
    ? scenario.minus(expenses) : null;
  const purchaseCapacity = committed !== null && expenses !== null
    ? Decimal.max(0, committed.minus(expenses)) : null;
  const stress = committed !== null && expenses !== null
    ? committed.minus(expenses) : null;
  return { committed, scenario, conservative, purchaseCapacity, stress };
}

export function safePurchaseLimit(
  capacity: Decimal | null,
  reserve: Decimal | null,
  incomplete = false,
): Decimal | null {
  if (incomplete || capacity === null || reserve === null) return null;
  if (!capacity.isFinite() || !reserve.isFinite()) return null;
  if (capacity.lt(0) || reserve.lt(0)) return null;
  return Decimal.max(0, capacity.minus(reserve));
}

export function summarizeFixedBudgets(
  rows: readonly {
    month: string;
    planned: string;
    spent: string;
  }[],
  currentMonth: string,
  endMonth: string,
  endDate?: string,
) {
  const validMonth = (month: string) => /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month);
  if (!validMonth(currentMonth) || !validMonth(endMonth) || currentMonth > endMonth ||
      (endDate !== undefined && (!parseCalendarDay(endDate) || endDate.slice(0, 7) !== endMonth))) {
    throw new RangeError("Invalid fixed expense budget period");
  }
  let planned = new Decimal(0);
  let spent = new Decimal(0);
  let current = new Decimal(0);
  let future = new Decimal(0);
  let overrun = new Decimal(0);

  for (const row of rows) {
    if (!validMonth(row.month)) throw new RangeError("Invalid fixed expense budget month");
    if (row.month < currentMonth || row.month > endMonth) continue;

    const budget = new Decimal(row.planned);
    const actual = new Decimal(row.spent);

    if (!budget.isFinite() || !actual.isFinite() ||
        budget.lt(0) || actual.lt(0)) {
      throw new RangeError("Invalid fixed expense budget");
    }

    planned = planned.plus(budget);
    spent = spent.plus(actual);

    const remaining = Decimal.max(0, budget.minus(actual));
    overrun = overrun.plus(Decimal.max(0, actual.minus(budget)));

    if (row.month === currentMonth) {
      current = current.plus(remaining);
    } else {
      const end = endDate && row.month === endMonth ? parseCalendarDay(endDate) : null;
      if (end) {
        const start = parseCalendarDay(row.month + "-01")!;
        const next = new Date(start);
        next.setUTCMonth(next.getUTCMonth() + 1);
        const share = new Decimal((+end - +start) / DAY_MS + 1).div((+next - +start) / DAY_MS);
        future = future.plus(remaining.mul(share));
      } else {
        future = future.plus(remaining);
      }
    }
  }

  return {
    planned, spent, current, future, overrun,
    total: current.plus(future),
  };
}


export function assessBudgetCoverage(
  rows: readonly { month: string }[],
  currentMonth: string,
  endMonth: string,
) {
  const valid = (month: string) =>
    /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month);

  if (!valid(currentMonth) || !valid(endMonth) || currentMonth > endMonth) {
    return { complete: false, missingMonths: [] as string[] };
  }

  const covered = new Set(rows.map(row => row.month));
  const missingMonths: string[] = [];
  let [year, month] = currentMonth.split("-").map(Number);

  for (let i = 0; i < 12; i++) {
    const key = String(year).padStart(4, "0") + "-" +
      String(month).padStart(2, "0");

    if (!covered.has(key)) missingMonths.push(key);

    if (key === endMonth) {
      return { complete: missingMonths.length === 0, missingMonths };
    }

    month++;
    if (month === 13) {
      month = 1;
      year++;
    }
  }

  return { complete: false, missingMonths };
}
