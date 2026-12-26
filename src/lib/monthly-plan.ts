import Decimal from "decimal.js";
import { istanbulDayStart } from "./smart-assistant/time";

export function monthWindow(month: string) {
  if (!/^(20[2-9]\d)-(0[1-9]|1[0-2])$/.test(month)) return null;
  const first = new Date(month + "-01T00:00:00Z");
  const boundary = (offset: number) => Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + offset, 1);
  return {
    start: istanbulDayStart(month + "-01"), end: istanbulDayStart(new Date(boundary(1)).toISOString().slice(0, 10)),
    previous: new Date(boundary(-1)).toISOString().slice(0, 7),
  };
}

export function breakEven(fixed: string, rate?: string) {
  if (!rate || !new Decimal(fixed).gt(0) || !new Decimal(rate).gt(0) || new Decimal(rate).gt(100)) return null;
  return new Decimal(fixed).mul(100).div(rate).toFixed(2, Decimal.ROUND_CEIL);
}
