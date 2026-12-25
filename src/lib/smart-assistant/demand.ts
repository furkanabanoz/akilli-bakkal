import Decimal from "decimal.js";

const dayMs = 86_400_000;

type Movement = {
  at: number;
  before: string | null;
  after: string | null;
  delta: string;
};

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
      const { at, before, after, delta } = movements[index++];
      if (at < day || before === null || after === null || !balance.eq(before)) return null;
      balance = new Decimal(after);
      if (!balance.eq(new Decimal(before).plus(delta)) || balance.lt(0)) return null;
      available &&= balance.gt(0);
    }
    if (available) days.add(day);
  }
  return days;
}

export function estimateDemand(values: readonly string[], piece: boolean) {
  if (values.length < 21) return null;
  let series: Decimal[];
  try {
    series = values.map(value => new Decimal(value));
  } catch {
    return null;
  }
  if (series.some(value => !value.isFinite() || value.lt(0)) || !series.some(value => value.gt(0))) return null;
  const models = [
    { name: "7 gözlem ortalaması", estimate: (until: number) => Decimal.sum(...series.slice(until - 7, until)).div(7) },
    { name: "7 gözlem ağırlıklı ortalama", estimate: (until: number) => series.slice(until - 7, until)
      .reduce((sum, value, index) => sum.plus(value.mul(index + 1)), new Decimal(0)).div(28) },
  ];
  if (series.length >= 35) models.push({
    name: "14 gözlem ortalaması",
    estimate: until => Decimal.sum(...series.slice(until - 14, until)).div(14),
  });
  const scored = models.map(model => {
    const start = series.length - 7;
    const MAE = series.slice(start).reduce((sum, actual, index) => sum.plus(actual.minus(model.estimate(start + index)).abs()), new Decimal(0)).div(7);
    return { ...model, MAE };
  });
  const model = scored.sort((first, second) => first.MAE.cmp(second.MAE))[0];
  const validationStart = series.length - 7;
  const daily = model.estimate(series.length);
  const mean = Decimal.sum(...series).div(series.length);
  const variability = series.reduce((sum, value) => sum.plus(value.minus(mean).pow(2)), new Decimal(0))
    .div(series.length).sqrt().div(mean);
  const digits = piece ? 0 : 3;
  return {
    method: model.name,
    daily: daily.toFixed(3),
    error: model.MAE.toFixed(3),
    validation: {
      expected: series.slice(validationStart).reduce((sum, _, index) => sum.plus(model.estimate(validationStart + index)), new Decimal(0)).toFixed(3),
      observed: Decimal.sum(...series.slice(validationStart)).toFixed(3),
    },
    variability: variability.toFixed(2),
    variabilityClass: variability.lte("0.5") ? "X" : variability.lte(1) ? "Y" : "Z",
    horizons: [7, 14, 30].map(days => ({
      days,
      expected: daily.mul(days).toFixed(digits),
      low: Decimal.max(0, daily.minus(model.MAE)).mul(days).toFixed(digits, Decimal.ROUND_FLOOR),
      high: daily.plus(model.MAE).mul(days).toFixed(digits, Decimal.ROUND_CEIL),
    })),
  };
}
