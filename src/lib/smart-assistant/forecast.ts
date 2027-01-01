import Decimal from "decimal.js";

const FlowDecimal = Decimal.clone({ precision: 40 });
const MAX_HISTORY_DAYS = 90;
const RECENT_ORIGIN_SLACK = 28;

type Method = "last-seven-mean" | "previous-weekday" | "last-fourteen-mean" | "two-weekday-mean";

const methods: readonly Method[] = [
  "last-seven-mean", "previous-weekday", "last-fourteen-mean", "two-weekday-mean",
];

/** PostgreSQL cash totals are signed, fixed-decimal amounts (not locale or scientific notation). */
export function readCashFlowValue(value: unknown): Decimal | null {
  if (typeof value !== "string" || !/^-?\d{1,20}(?:\.\d{1,2})?$/.test(value)) return null;
  try {
    const amount = new FlowDecimal(value);
    return amount.isFinite() ? amount : null;
  } catch {
    return null;
  }
}

function readHistory(values: readonly string[]): Decimal[] | null {
  if (!Array.isArray(values)) return null;
  const series: Decimal[] = [];
  for (const value of values.slice(-MAX_HISTORY_DAYS)) {
    const amount = readCashFlowValue(value);
    if (amount === null) return null;
    series.push(amount);
  }
  return series;
}

/**
 * Predict a whole horizon from an origin using only records BEFORE that origin.
 * A future day's weekday is aligned to the last completed week's day. With
 * delay=1 we skip today instead of adding its already observed partial flow.
 */
function total(series: readonly Decimal[], origin: number, days: number, delay: 0 | 1, method: Method) {
  if (method === "last-seven-mean" || method === "last-fourteen-mean") {
    const count = method === "last-seven-mean" ? 7 : 14;
    return FlowDecimal.sum(...series.slice(origin - count, origin)).div(count).mul(days);
  }
  let result = new FlowDecimal(0);
  for (let offset = 0; offset < days; offset++) {
    const position = (offset + delay) % 7;
    const priorWeek = series[origin - 7 + position];
    result = result.plus(method === "previous-weekday" ? priorWeek
      : priorWeek.plus(series[origin - 14 + position]).div(2));
  }
  return result;
}

function residual(series: readonly Decimal[], origin: number, days: number, delay: 0 | 1, method: Method) {
  const actual = FlowDecimal.sum(...series.slice(origin + delay, origin + delay + days));
  return actual.minus(total(series, origin, days, delay, method));
}

function mean(values: readonly Decimal[]) {
  return FlowDecimal.sum(...values).div(values.length);
}

function integerRange(first: number, last: number) {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

/**
 * Select a method on one set of recent complete rolling-origin windows and
 * evaluate the frozen method on later windows. Importantly, the LAST target
 * day used to select the method must have completed BEFORE the first holdout
 * origin, including the skipped day when delay=1. No holdout error feeds
 * model selection; the holdout forecasts may use prior observations as in
 * real operation. Overlapping windows are NOT independent observations.
 */
function backtest(series: readonly Decimal[], days: number, delay: 0 | 1, minTraining: number) {
  let nonzero = 0;
  let firstActiveOrigin = -1;
  for (let index = 0; index < series.length; index++) {
    if (!series[index].isZero() && ++nonzero === 7) {
      firstActiveOrigin = index + 1;
      break;
    }
  }
  if (firstActiveOrigin < 0) return null;
  const lastOrigin = series.length - delay - days;
  const gap = days + delay;
  const firstOrigin = Math.max(minTraining, firstActiveOrigin, lastOrigin - gap - RECENT_ORIGIN_SLACK);
  if (firstOrigin + gap > lastOrigin) return null;

  // Split excess origins evenly around the chronological separation gap.
  const selectionEnd = Math.floor((firstOrigin + lastOrigin - gap) / 2);
  const evaluationStart = selectionEnd + gap;
  const selectionOrigins = integerRange(firstOrigin, selectionEnd);
  const evaluationOrigins = integerRange(evaluationStart, lastOrigin);
  // A one-day forecast has ample possible origins; do not publish it on
  // only one training/selection error or a pair of evaluation observations.
  if (days === 1 && (selectionOrigins.length < 3 || evaluationOrigins.length < 3)) return null;

  // With only one or two selection windows (common for a 30-day horizon),
  // keep candidate complexity low rather than fit four models to one error.
  const eligibleMethods = selectionOrigins.length >= 3 ? methods : methods.slice(0, 2);
  const candidates = eligibleMethods.map(method => ({
    method,
    error: mean(selectionOrigins.map(origin => residual(series, origin, days, delay, method).abs())),
  }));
  // Array#sort is stable; exact ties favor the simpler preceding model.
  const selected = candidates.sort((a, b) => a.error.cmp(b.error))[0];
  const errors = evaluationOrigins.map(origin => residual(series, origin, days, delay, selected.method));
  const absoluteErrors = errors.map(error => error.abs());
  const worst = FlowDecimal.max(...absoluteErrors);

  const prediction = total(series, series.length, days, delay, selected.method);
  // Historical max absolute HOLDOUT error gives an empirical uncertainty
  // envelope, not a probability/confidence interval or repayment guarantee.
  // Round outward so display rounding never narrows that envelope.
  return {
    method: selected.method,
    value: prediction.toFixed(2),
    low: prediction.minus(worst).toFixed(2, Decimal.ROUND_FLOOR),
    high: prediction.plus(worst).toFixed(2, Decimal.ROUND_CEIL),
    error: mean(absoluteErrors).toFixed(2),
    evidence: {
      historyDays: series.length,
      nonzeroDays: series.filter(value => !value.isZero()).length,
      selectionWindows: selectionOrigins.length,
      evaluationWindows: evaluationOrigins.length,
      independentEvaluationWindows: 1 + Math.floor((evaluationOrigins.length - 1) / days),
      selectionError: selected.error.toFixed(2),
      meanSignedError: mean(errors).toFixed(2),
      worstAbsoluteError: worst.toFixed(2, Decimal.ROUND_CEIL),
    },
  };
}

export function forecastFlowHorizon(values: readonly string[], days: 7 | 15 | 30, delay: 0 | 1 = 0) {
  if (![7, 15, 30].includes(days) || (delay !== 0 && delay !== 1)) return null;
  const series = readHistory(values);
  if (series === null) return null;
  const result = backtest(series, days, delay, 21);
  return result ? { days, ...result } : null;
}

export function forecastDailyFlow(values: readonly string[]) {
  const series = readHistory(values);
  if (series === null || series.length < 21) return null;
  const result = backtest(series, 1, 0, 14);
  return result ? { ...result, days: series.length } : null;
}
