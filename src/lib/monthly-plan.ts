import Decimal from "decimal.js";

export function monthWindow(month: string) {
  if (!/^(20[2-9]\d)-(0[1-9]|1[0-2])$/.test(month)) return null;
  const first = new Date(month + "-01T00:00:00Z");
  const boundary = (offset: number) => Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + offset, 1);
  return {
    start: new Date(boundary(0) - 10800000), end: new Date(boundary(1) - 10800000),
    previous: new Date(boundary(-1)).toISOString().slice(0, 7),
  };
}

export function breakEven(fixed: string, rate?: string) {
  if (!rate || !new Decimal(fixed).gt(0) || !new Decimal(rate).gt(0) || new Decimal(rate).gt(100)) return null;
  return new Decimal(fixed).mul(100).div(rate).toFixed(2, Decimal.ROUND_CEIL);
}
