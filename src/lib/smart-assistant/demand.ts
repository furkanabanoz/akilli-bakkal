import Decimal from "decimal.js";
import { weekdayDemandProfile, weekdayGroups } from "./seasonality";
import { addCalendarDays, istanbulWeekdayIndex } from "./time";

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

export function estimateDemand(
  values: readonly string[],
  piece: boolean,
  calendar?: { days: readonly string[]; forecastStart: string },
) {
  if (values.length < 21) return null;
  let series: Decimal[];
  try {
    series = values.map(value => new Decimal(value));
  } catch {
    return null;
  }
  if (series.some(value => !value.isFinite() || value.lt(0)) || !series.some(value => value.gt(0))) return null;
  const models: { name: string; estimate: (until: number, day?: string) => Decimal }[] = [
    { name: "7 gözlem ortalaması", estimate: (until: number) => Decimal.sum(...series.slice(until - 7, until)).div(7) },
    { name: "7 gözlem ağırlıklı ortalama", estimate: (until: number) => series.slice(until - 7, until)
      .reduce((sum, value, index) => sum.plus(value.mul(index + 1)), new Decimal(0)).div(28) },
  ];
  if (series.length >= 35) models.push({
    name: "14 gözlem ortalaması",
    estimate: until => Decimal.sum(...series.slice(until - 14, until)).div(14),
  });
  const validationStart = series.length - 7;
  const nonzeroTrainingDays = series.slice(0, validationStart).filter(volume => volume.gt(0)).length;
  if (nonzeroTrainingDays >= 3 && nonzeroTrainingDays <= validationStart / 3) {
    const estimates = intermittentDemand(series);
    models.push({ name: "Seyrek talep (Croston-SBA)", estimate: until => estimates[until - 1] });
  }
  if (calendar && calendar.days.length === series.length && validationStart >= 28) {
    const groups = weekdayGroups(calendar.days, validationStart);
    if (groups.every(group => group.length >= 3)) {
      const observed = weekdayGroups(calendar.days, series.length);
      models.push({
        name: "Haftanın günü ortalaması",
        estimate: (until, day) => {
          const indices = observed[istanbulWeekdayIndex(day ?? calendar.days[until])]
            .filter(index => index < until);
          return Decimal.sum(...indices.map(index => series[index])).div(indices.length);
        },
      });
    }
  }
  const scored = models.map(model => {
    const MAE = series.slice(validationStart).reduce((sum, actual, index) => {
      const until = validationStart + index;
      return sum.plus(actual.minus(model.estimate(until, calendar?.days[until])).abs());
    }, new Decimal(0)).div(7);
    return { ...model, MAE };
  });
  const model = scored.sort((first, second) => first.MAE.cmp(second.MAE))[0];
  const horizon = (days: number) => {
    if (!calendar) return model.estimate(series.length).mul(days);
    return Array.from({ length: days }, (_, offset) => addCalendarDays(calendar.forecastStart, offset))
      .reduce((sum, day) => sum.plus(model.estimate(series.length, day)), new Decimal(0));
  };
  const daily = horizon(7).div(7);
  const mean = Decimal.sum(...series).div(series.length);
  const dailyStandardDeviation = series.reduce((sum, value) => sum.plus(value.minus(mean).pow(2)), new Decimal(0))
    .div(series.length).sqrt();
  const variability = dailyStandardDeviation.div(mean);
  const digits = piece ? 0 : 3;
  return {
    method: model.name,
    daily: daily.toFixed(3),
    dailyStandardDeviation: dailyStandardDeviation.toString(),
    error: model.MAE.toFixed(3),
    validation: {
      expected: series.slice(validationStart).reduce((sum, _, index) => {
        const until = validationStart + index;
        return sum.plus(model.estimate(until, calendar?.days[until]));
      }, new Decimal(0)).toFixed(3),
      observed: Decimal.sum(...series.slice(validationStart)).toFixed(3),
    },
    variability: variability.toFixed(2),
    variabilityClass: variability.lte("0.5") ? "X" : variability.lte(1) ? "Y" : "Z",
    weekdayProfile: calendar ? weekdayDemandProfile(calendar.days, series) : null,
    horizons: [7, 14, 30].map(days => {
      const expected = horizon(days);
      const error = model.MAE.mul(new Decimal(days).sqrt());
      return {
        days,
        expected: expected.toFixed(digits),
        low: Decimal.max(0, expected.minus(error)).toFixed(digits, Decimal.ROUND_FLOOR),
        high: expected.plus(error).toFixed(digits, Decimal.ROUND_CEIL),
      };
    }),
  };
}
