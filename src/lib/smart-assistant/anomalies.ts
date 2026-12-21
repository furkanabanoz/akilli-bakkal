import Decimal from "decimal.js";

function median(values: readonly Decimal[]) {
  const sorted = [...values].sort((a, b) => a.cmp(b));
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : sorted[middle - 1].plus(sorted[middle]).div(2);
}

export function detectExpenseIncrease(history: readonly string[], actual: string) {
  if (history.length < 14) return null;
  const values = history.map(value => new Decimal(value));
  const observed = new Decimal(actual);
  const baseline = median(values);
  const deviation = median(values.map(value => value.minus(baseline).abs()));
  if (!deviation.gt(0) || !observed.gt(baseline)) return null;
  const score = observed.minus(baseline).mul("0.6745").div(deviation);
  return score.gte("3.5") ? { actual: observed, baseline, deviation, days: history.length } : null;
}
