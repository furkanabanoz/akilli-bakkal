import Decimal from "decimal.js";

const Money = Decimal.clone({ precision: 32 });

// No thousands separators or implicit rounding; negative net totals are
// valid when refunds exceed card collections in the selected period.
export function parsePosStatementNet(raw: string) {
  const value = raw.trim();
  if (!/^-?\d{1,16}(?:[.,]\d{1,2})?$/.test(value)) return null;
  return new Money(value.replace(",", "."));
}

export function comparePosStatementNet(bookNet: string, actualRaw: string) {
  const actual = parsePosStatementNet(actualRaw);
  if (actual === null) return null;
  return new Money(bookNet).minus(actual).toFixed(2);
}
