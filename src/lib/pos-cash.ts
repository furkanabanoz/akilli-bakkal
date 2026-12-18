import Decimal from "decimal.js";

export function cashSuggestions(due: string): string[] {
  const total = Decimal.max(0, due).toDecimalPlaces(2);
  if (total.isZero()) return [];
  if (total.lte(50)) return [...new Set([total.toFixed(2),
    ...[5, 10, 20, 50, 100, 200].filter((value) => total.lte(value)).map((value) => new Decimal(value).toFixed(2))])].slice(0, 5);
  const hundred = total.div(100).ceil().mul(100);
  return [...new Set([total, total.div(50).ceil().mul(50), hundred,
    hundred.add(100), total.div(500).ceil().mul(500)]
    .map((value) => value.toFixed(2)))].slice(0, 5);
}

export function cashDifference(due: string, received: string) {
  const normalized = received.trim().replace(",", ".");
  const valid = /^\d+(?:\.\d{0,2})?$/.test(normalized);
  const amount = new Decimal(valid ? normalized : "0");
  return { valid, change: Decimal.max(0, amount.sub(due)).toFixed(2),
    shortage: Decimal.max(0, new Decimal(due).sub(amount)).toFixed(2) };
}
