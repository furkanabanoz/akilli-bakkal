import Decimal from "decimal.js";

type Method = "last-seven-mean" | "previous-weekday";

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
