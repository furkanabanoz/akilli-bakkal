import Decimal from "decimal.js";

function median(values: readonly Decimal[]) {
  if (values.length === 0) return null; // Reject empty history

  const sorted = [...values].sort((a, b) => a.cmp(b));
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : sorted[middle - 1].plus(sorted[middle]).div(2);
}

export function detectExpenseIncrease(history: readonly string[], actual: string) {
  const result = detectDeviation(history, actual, 14);
  return result?.direction === "up" ? result : null;
}

export function detectDeviation(history: readonly string[], actual: string, minimum: number) {
  if (minimum <= 0 || !Number.isInteger(minimum)) return null; // Minimum must be a positive integer
  if (history.length < minimum) return null; // Reject insufficient history

  const values: Decimal[] = [];
  for (const value of history) {
    try {
      const decimalValue = new Decimal(value);
      if (!decimalValue.isFinite()) return null; // Reject non-finite values
      values.push(decimalValue);
    } catch {
      return null; // Catch invalid Decimal constructor inputs
    }
  }

  try {
    const observed = new Decimal(actual);
    if (!observed.isFinite()) return null; // Validate actual value

    const baseline = median(values);
    if (baseline === null) return null;

    const deviationValues = values.map(value => value.minus(baseline).abs());
    const deviation = median(deviationValues);
    if (deviation === null || !deviation.gt(0)) return null;

    const score = observed.minus(baseline).mul("0.6745").div(deviation);
    return score.abs().gte("3.5")
      ? { actual: observed, baseline, deviation, days: history.length, direction: score.gt(0) ? "up" as const : "down" as const }
      : null;
  } catch {
    return null; // Catch invalid Decimal constructor inputs for actual value
  }
}


/**
 * Expense-specific anomaly detection.
 * For a zero-MAD baseline, use conservative absolute and relative thresholds.
 * A zero baseline alone is insufficient evidence of an abnormal expense.
 */
export function detectExpenseSpike(history: readonly string[], actual: string) {
  if (history.length < 14) return null;

  try {
    const values = history.map(value => new Decimal(value));
    const observed = new Decimal(actual);

    if (!observed.isFinite() || observed.lt(0)) return null;
    if (values.some(value => !value.isFinite() || value.lt(0))) return null;

    const baseline = median(values);
    if (baseline === null || !baseline.gt(0)) return null;

    const deviation = median(values.map(value => value.minus(baseline).abs()));
    if (deviation === null || !deviation.isFinite()) return null;

    if (deviation.gt(0)) {
      return detectExpenseIncrease(history, actual);
    }

    const increase = observed.minus(baseline);

    if (observed.lt(baseline.mul(3)) || increase.lt(100)) {
      return null;
    }

    return {
      actual: observed,
      baseline,
      deviation,
      days: history.length,
      direction: "up" as const,
    };
  } catch {
    return null;
  }
}

/**
 * Build a complete calendar series from the known observation window.
 * Missing days inside that window represent zero recorded expenses.
 */
export function buildDenseDailyTotals(
  rows: readonly { day: string; total: string }[],
  from: string,
  toExclusive: string,
): string[] | null {
  const parseDay = (key: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
    const date = new Date(key + "T00:00:00Z");
    return Number.isFinite(+date) &&
      date.toISOString().slice(0, 10) === key ? date : null;
  };

  const start = parseDay(from);
  const end = parseDay(toExclusive);
  const dayMs = 86_400_000;

  if (!start || !end || end <= start) return null;
  if ((+end - +start) / dayMs > 366) return null;

  const totals = new Map<string, Decimal>();

  try {
    for (const row of rows) {
      if (!parseDay(row.day)) return null;

      const amount = new Decimal(row.total);
      if (!amount.isFinite() || amount.lt(0)) return null;
      if (row.day < from || row.day >= toExclusive) continue;

      totals.set(
        row.day,
        (totals.get(row.day) ?? new Decimal(0)).plus(amount),
      );
    }

    const result: string[] = [];

    for (let time = +start; time < +end; time += dayMs) {
      const key = new Date(time).toISOString().slice(0, 10);
      result.push(totals.get(key)?.toString() ?? "0");
    }

    return result;
  } catch {
    return null;
  }
}
