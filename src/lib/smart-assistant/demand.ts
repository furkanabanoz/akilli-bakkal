import Decimal from "decimal.js";
import { weekdayDemandProfile } from "./seasonality";
import { parseCalendarDay } from "./time";

const dayMs = 86_400_000;

type Movement = {
  at: number;
  before: string | null;
  after: string | null;
  delta: string;
  fullyStocked?: boolean;
};

function intermittentDemand(series: readonly Decimal[]) {
  const smoothing = new Decimal("0.1");
  let last = -1;
  let size = new Decimal(0);
  let interval = new Decimal(0);
  return series.map((volume, index) => {
    if (volume.gt(0)) {
      if (last < 0) {
        size = volume;
        interval = new Decimal(index + 1);
      } else {
        size = size.plus(smoothing.mul(volume.minus(size)));
        interval = interval.plus(smoothing.mul(index - last).minus(smoothing.mul(interval)));
      }
      last = index;
    }
    return interval.gt(0) ? size.div(interval).mul("0.95") : new Decimal(0);
  });
}

export function stockedDays(start: number, end: number, opening: string, movements: readonly Movement[]) {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    end <= start ||
    (end - start) % dayMs !== 0 ||
    (end - start) / dayMs > 366
  ) return null;

  let balance: Decimal;
  try {
    balance = new Decimal(opening);
    if (!balance.isFinite() || balance.lt(0)) return null;

    let previous = start;
    for (const movement of movements) {
      if (
        !Number.isSafeInteger(movement.at) ||
        movement.at < previous ||
        movement.at >= end ||
        movement.before === null ||
        movement.after === null
      ) return null;

      const before = new Decimal(movement.before);
      const after = new Decimal(movement.after);
      const delta = new Decimal(movement.delta);

      if (
        !before.isFinite() ||
        !after.isFinite() ||
        !delta.isFinite() ||
        before.lt(0) ||
        after.lt(0) ||
        !before.plus(delta).eq(after)
      ) return null;

      previous = movement.at;
    }
  } catch {
    return null;
  }

  const days = new Set<number>();
  let index = 0;
  for (let day = start; day < end; day += dayMs) {
    let available = balance.gt(0);
    while (index < movements.length && movements[index].at < day + dayMs) {
      const { at, before, after, delta, fullyStocked } = movements[index++];
      if (at < day || before === null || after === null || !balance.eq(before)) return null;
      balance = new Decimal(after);
      if (!balance.eq(new Decimal(before).plus(delta)) || balance.lt(0)) return null;
      available &&= fullyStocked !== false && balance.gt(0);
    }
    if (available) days.add(day);
  }
  return days;
}

const ZERO = new Decimal(0);
const HOLDOUT_DAYS = 7;
const MIN_SELECTION_DAYS = 7;
const MAX_SELECTION_DAYS = 28;
const MAX_HISTORY = 366;

type DemandModel = {
  name: string;
  firstOrigin: number;
  // Every predictor only reads observations strictly before origin.
  atOrigin: (origin: number) => (step: number, weekday?: number) => Decimal;
};

function prefixSums(values: readonly Decimal[]) {
  const sums = [ZERO];
  for (const value of values) sums.push(sums[sums.length - 1].plus(value));
  return sums;
}

function forecastCalendar(calendar: { days: readonly string[]; forecastStart: string } | undefined, length: number) {
  if (!calendar) return { valid: true as const, days: null, weekdays: null, futureWeekdays: null, gap: 0, coverage: 1 };
  if (calendar.days.length !== length) return { valid: false as const };
  const dates = calendar.days.map(day => parseCalendarDay(day));
  const start = parseCalendarDay(calendar.forecastStart);
  if (!start || dates.some(date => date === null)) return { valid: false as const };
  const days = dates.map(date => +date! / dayMs);
  if (days.some((day, index) => index > 0 && day <= days[index - 1]) || +start / dayMs <= days[length - 1]) {
    return { valid: false as const };
  }
  const gap = +start / dayMs - days[length - 1] - 1;
  return {
    valid: true as const,
    days,
    weekdays: dates.map(date => (date!.getUTCDay() + 6) % 7),
    futureWeekdays: Array.from({ length: 30 }, (_, index) => (start.getUTCDay() + 6 + index) % 7),
    gap,
    coverage: length / (+start / dayMs - days[0]),
  };
}

/**
 * Demand estimates conditional on stock being available. Select the model using
 * rolling origins BEFORE the last seven suitable observations. Keep those
 * final observations for a fixed-origin, independently evaluated holdout.
 *
 * Bands are historical empirical error envelopes (or explicitly scaled shorter
 * windows when contiguous history is missing), not statistical confidence
 * intervals or a guarantee that future demand lies inside the range.
 */
export function estimateDemand(
  values: readonly string[],
  piece: boolean,
  calendar?: { days: readonly string[]; forecastStart: string },
) {
  if (values.length < 21 || values.length > MAX_HISTORY) return null;
  let series: Decimal[];
  try {
    series = values.map(value => new Decimal(value));
  } catch {
    return null;
  }
  if (series.some(value => !value.isFinite() || value.lt(0) || value.gte("100000000")) ||
      !series.some(value => value.gt(0))) return null;

  const dates = forecastCalendar(calendar, series.length);
  if (!dates.valid) return null;
  const { days: calendarDays, weekdays, futureWeekdays } = dates;
  const end = series.length;
  const selectionEnd = end - HOLDOUT_DAYS;
  const sums = prefixSums(series);
  const average = (origin: number, size: number) => sums[origin].minus(sums[origin - size]).div(size);
  const constant = (value: Decimal) => () => value;
  const baseline: DemandModel = {
    name: "7 gözlem ortalaması",
    firstOrigin: 7,
    atOrigin: origin => constant(average(origin, 7)),
  };
  const models: DemandModel[] = [
    baseline,
    {
      name: "7 gözlem ağırlıklı ortalama",
      firstOrigin: 7,
      atOrigin: origin => constant(series.slice(origin - 7, origin)
        .reduce((sum, value, index) => sum.plus(value.mul(index + 1)), ZERO).div(28)),
    },
  ];
  if (selectionEnd >= 14 + MIN_SELECTION_DAYS) models.push({
    name: "14 gözlem ortalaması",
    firstOrigin: 14,
    atOrigin: origin => constant(average(origin, 14)),
  });

  const trainingPositive = series.slice(0, selectionEnd).filter(value => value.gt(0)).length;
  if (trainingPositive >= 3 && trainingPositive <= selectionEnd / 3) {
    let events = 0;
    const first = series.slice(0, selectionEnd).findIndex(value => {
      if (value.gt(0)) events++;
      return events === 3;
    }) + 1;
    // A later-arriving candidate must have enough genuinely scored origins.
    if (first <= selectionEnd - MIN_SELECTION_DAYS) {
      const estimates = intermittentDemand(series);
      models.push({
        name: "Seyrek talep (Croston-SBA)",
        firstOrigin: first,
        atOrigin: origin => constant(estimates[origin - 1]),
      });
    }
  }

  if (weekdays) {
    // Prefix tables avoid shifted weekdays after stockouts and repeated
    // accumulation of every previous observation for every backtest.
    const byWeekday = Array.from({ length: 7 }, () => ({ totals: [ZERO], counts: [0] }));
    for (let index = 0; index < end; index++) {
      for (const [weekday, item] of byWeekday.entries()) {
        const matches = weekdays[index] === weekday;
        item.totals.push(item.totals[index].plus(matches ? series[index] : ZERO));
        item.counts.push(item.counts[index] + Number(matches));
      }
    }
    const first = Array.from({ length: selectionEnd + 1 }, (_, index) => index)
      .find(origin => byWeekday.every(item => item.counts[origin] >= 3));
    if (first !== undefined && first <= selectionEnd - MIN_SELECTION_DAYS) {
      models.push({
        name: "Haftanın günü ortalaması",
        firstOrigin: first,
        atOrigin: origin => (_step, weekday) => {
          if (weekday === undefined) return average(origin, 7);
          const item = byWeekday[weekday];
          return item.totals[origin].div(item.counts[origin]);
        },
      });
    }
  }

  // The damped trend candidate is available only for non-sparse training
  // histories. It uses two adjacent 7-observation averages and caps the daily
  // slope at one seventh of recent mean, then damps future changes so long
  // horizon growth is not an unbounded straight-line extrapolation.
  if (selectionEnd >= 14 + MIN_SELECTION_DAYS && trainingPositive >= selectionEnd * 2 / 3) {
    const trendSteps = [ZERO];
    let weight = new Decimal(1);
    for (let step = 0; step < 30; step++) {
      trendSteps.push(trendSteps[step].plus(weight));
      weight = weight.mul("0.85");
    }
    models.push({
      name: "Sönümlü eğilim",
      firstOrigin: 14,
      atOrigin: origin => {
        const recent = average(origin, 7);
        const rawSlope = recent.minus(average(origin - 7, 7)).div(7);
        const cap = recent.div(7);
        const slope = Decimal.max(cap.negated(), Decimal.min(cap, rawSlope));
        const level = recent.plus(slope.mul(3));
        return step => Decimal.max(0, level.plus(slope.mul(trendSteps[step + 1])));
      },
    });
  }

  const firstSelection = Math.max(selectionEnd - MAX_SELECTION_DAYS, ...models.map(model => model.firstOrigin));
  const selectionDays = selectionEnd - firstSelection;
  if (selectionDays < MIN_SELECTION_DAYS) return null;
  const selectionScore = (model: DemandModel) => {
    let absolute = ZERO;
    for (let origin = firstSelection; origin < selectionEnd; origin++) {
      absolute = absolute.plus(series[origin].minus(model.atOrigin(origin)(0, weekdays?.[origin])).abs());
    }
    return absolute.div(selectionDays);
  };
  // Ties retain the simpler, earlier candidate rather than fitting extra
  // parameters that did not demonstrate an improvement in training.
  const scored = models.map(model => ({ model, error: selectionScore(model) }));
  let selected = scored[0];
  for (const candidate of scored.slice(1)) if (candidate.error.lt(selected.error)) selected = candidate;
  const model = selected.model;
  const selectionActual = sums[selectionEnd].minus(sums[firstSelection]);
  const selectionWape = selectionActual.gt(0) ? selected.error.mul(selectionDays).div(selectionActual).mul(100) : null;

  const windowError = (candidate: DemandModel, origin: number, length: number) => {
    const predict = candidate.atOrigin(origin);
    let expected = ZERO;
    let absolute = ZERO;
    for (let offset = 0; offset < length; offset++) {
      const value = predict(offset, weekdays?.[origin + offset]);
      expected = expected.plus(value);
      absolute = absolute.plus(value.minus(series[origin + offset]).abs());
    }
    const observed = sums[origin + length].minus(sums[origin]);
    return { expected, observed, absolute, totalError: expected.minus(observed).abs() };
  };
  // Do not refit the chosen model on any of the held-out observations. The
  // entire seven-observation forecast is generated from the same origin.
  const holdout = windowError(model, selectionEnd, HOLDOUT_DAYS);
  const baselineHoldout = windowError(baseline, selectionEnd, HOLDOUT_DAYS);
  const modelError = holdout.absolute.div(HOLDOUT_DAYS);
  const baselineError = baselineHoldout.absolute.div(HOLDOUT_DAYS);
  const wape = holdout.observed.gt(0) ? holdout.absolute.div(holdout.observed).mul(100) : null;
  const bias = holdout.observed.gt(0) ? holdout.expected.minus(holdout.observed).div(holdout.observed).mul(100) : null;
  const positiveDays = series.filter(value => value.gt(0)).length;
  const holdoutContiguous = !calendarDays ||
    calendarDays[end - 1] - calendarDays[selectionEnd] === HOLDOUT_DAYS - 1;
  const competitive = modelError.lte(baselineError.mul("1.25"));
  const quality = wape !== null && bias !== null && selectionWape !== null && competitive &&
    selectionWape.lte(35) && end >= 56 && positiveDays >= 10 && wape.lte(25) && bias.abs().lte(20) &&
    holdoutContiguous && dates.gap <= 3 && dates.coverage >= 0.7 ? "HIGH" as const
      : wape !== null && bias !== null && selectionWape !== null && competitive && selectionWape.lte(65) && end >= 35 && positiveDays >= 4 &&
        wape.lte(50) && bias.abs().lte(35) && dates.gap <= 7 && dates.coverage >= 0.5 ? "MEDIUM" as const
        : "LOW" as const;

  // Fit the selected model on all available history only AFTER evaluation.
  const predictFuture = model.atOrigin(end);
  const horizon = (length: number) => Array.from({ length }, (_, offset) => predictFuture(offset, futureWeekdays?.[offset]))
    .reduce((sum, value) => sum.plus(value), ZERO);
  const daily = horizon(7).div(7);
  const mean = sums[end].div(end);
  const dailyStandardDeviation = series.reduce((sum, value) => sum.plus(value.minus(mean).pow(2)), ZERO)
    .div(end).sqrt();
  const variability = dailyStandardDeviation.div(mean);
  const digits = piece ? 0 : 3;

  // Retrospective rolling fixed-origin errors for fully observed windows only.
  // An excluded stockout never becomes a zero sale or a falsely contiguous
  // calendar window. Overlapping windows are evidence, not independent draws.
  const rolling = new Map<number, { samples: number; maximum: Decimal }>();
  const rollingTotals = new Map<number, Decimal[]>();
  const expectedAt = (origin: number, length: number) => {
    let totals = rollingTotals.get(origin);
    if (!totals) {
      const predict = model.atOrigin(origin);
      totals = [ZERO];
      for (let offset = 0; offset < Math.min(30, end - origin); offset++) {
        totals.push(totals[offset].plus(predict(offset, weekdays?.[origin + offset])));
      }
      rollingTotals.set(origin, totals);
    }
    return totals[length];
  };
  const empirical = (length: number) => {
    const cached = rolling.get(length);
    if (cached) return cached;
    let samples = 0;
    let maximum = ZERO;
    for (let origin = model.firstOrigin; origin + length <= end; origin++) {
      if (calendarDays && calendarDays[origin + length - 1] - calendarDays[origin] !== length - 1) continue;
      const observed = sums[origin + length].minus(sums[origin]);
      maximum = Decimal.max(maximum, expectedAt(origin, length).minus(observed).abs());
      samples++;
    }
    const result = { samples, maximum };
    rolling.set(length, result);
    return result;
  };
  const bands = [7, 14, 30].map(length => {
    // Three windows is a minimum descriptive evidence bar, not a coverage
    // probability. If history cannot support the requested horizon, scale
    // the longest usable shorter empirical error linearly and label it.
    const sampleDays = [length, ...[14, 7, 1].filter(value => value < length)]
      .find(value => empirical(value).samples >= 3) ?? 1;
    const observed = empirical(sampleDays);
    const retrospective = sampleDays === length ? observed.maximum : observed.maximum.mul(length).div(sampleDays);
    // Reflect the independently observed latest total miss as a conservative
    // floor; older windows alone can hide a sudden change in demand.
    const independent = length === HOLDOUT_DAYS ? holdout.totalError : holdout.totalError.mul(length).div(HOLDOUT_DAYS);
    const error = Decimal.max(retrospective, independent);
    const expected = horizon(length);
    return {
      horizon: {
        days: length,
        expected: expected.toFixed(digits),
        low: Decimal.max(0, expected.minus(error)).toFixed(digits, Decimal.ROUND_FLOOR),
        high: expected.plus(error).toFixed(digits, Decimal.ROUND_CEIL),
      },
      evidence: {
        days: length,
        method: sampleDays === length ? "ROLLING_FULL_WINDOW" as const : "SCALED_SHORTER_WINDOW" as const,
        samples: observed.samples,
        sampleDays,
        holdoutAdjusted: independent.gt(retrospective),
      },
    };
  });
  return {
    method: model.name,
    daily: daily.toFixed(3),
    dailyStandardDeviation: dailyStandardDeviation.toString(),
    error: modelError.toFixed(3),
    validation: { expected: holdout.expected.toFixed(3), observed: holdout.observed.toFixed(3) },
    evidence: {
      quality,
      observedDays: end,
      selectionDays,
      holdoutDays: HOLDOUT_DAYS,
      positiveDays,
      holdoutWape: wape?.toFixed(1) ?? null,
      holdoutBias: bias?.toFixed(1) ?? null,
      baselineError: baselineError.toFixed(3),
      modelError: modelError.toFixed(3),
      selectionError: selected.error.toFixed(3),
      selectionWape: selectionWape?.toFixed(1) ?? null,
      holdoutContiguous,
      recentCalendarGapDays: dates.gap,
      horizonBands: bands.map(band => band.evidence),
    },
    variability: variability.toFixed(2),
    variabilityClass: variability.lte("0.5") ? "X" : variability.lte(1) ? "Y" : "Z",
    weekdayProfile: calendar ? weekdayDemandProfile(calendar.days, series) : null,
    horizons: bands.map(band => band.horizon),
  };
}
