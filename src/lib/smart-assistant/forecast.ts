import Decimal from "decimal.js";

type Method = "last-seven-mean" | "previous-weekday";

export function forecastFlowHorizon(values: readonly string[], days: 7 | 15 | 30, delay: 0 | 1 = 0) {
  const firstValidation = values.length - 2 * days - delay;
  if (firstValidation < 21) return null;
  const valuesDecimal = values.map(value => new Decimal(value));
  if (valuesDecimal.slice(0, firstValidation).filter(value => !value.isZero()).length < 7) return null;
  const total = (index: number, method: Method) => {
    const week = valuesDecimal.slice(index - 7, index);
    if (method === "last-seven-mean") return Decimal.sum(...week).div(7).mul(days);
    return Array.from({ length: days }, (_, offset) => week[(offset + delay) % 7])
      .reduce((sum, value) => sum.plus(value), new Decimal(0));
  };
  const methods = (["last-seven-mean", "previous-weekday"] as const).map(method => {
    const errors = [firstValidation, firstValidation + days].map(index =>
      Decimal.sum(...valuesDecimal.slice(index + delay, index + delay + days)).minus(total(index, method)).abs());
    return { method, error: Decimal.sum(...errors).div(2), range: Decimal.max(...errors) };
  });
  const best = methods.sort((a, b) => a.error.cmp(b.error))[0];
  const estimate = total(values.length, best.method);
  return { days, value: estimate.toFixed(2), low: estimate.minus(best.range).toFixed(2),
    high: estimate.plus(best.range).toFixed(2), error: best.error.toFixed(2), method: best.method };
}

function estimate(series: readonly Decimal[], index: number, method: Method) {
  if (method === "previous-weekday") return series[index - 7];
  return Decimal.sum(...series.slice(index - 7, index)).div(7);
}

export function forecastDailyFlow(values: readonly string[]) {
  if (values.length < 21) return null;
  const series = values.map(value => new Decimal(value));
  if (series.some(value => !value.isFinite()) || series.filter(value => !value.isZero()).length < 7) return null;
  const firstValidation = series.length - 7;
  const candidates = (["last-seven-mean", "previous-weekday"] as const).map(method => {
    const errors = series.slice(firstValidation).map((actual, offset) =>
      actual.minus(estimate(series, firstValidation + offset, method)).abs());
    return { method, error: Decimal.sum(...errors).div(errors.length), maximumError: Decimal.max(...errors) };
  });
  candidates.sort((a, b) => a.error.cmp(b.error));
  const selected = candidates[0];
  const value = estimate(series, series.length, selected.method);
  return {
    method: selected.method,
    value: value.toFixed(2),
    low: value.minus(selected.maximumError).toFixed(2),
    high: value.plus(selected.maximumError).toFixed(2),
    error: selected.error.toFixed(2),
    days: values.length,
  };
}
