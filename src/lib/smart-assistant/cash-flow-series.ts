import { readCashFlowValue } from "./forecast";
import { addCalendarDays, parseCalendarDay, DAY_MS } from "./time";

type DailyCashTotal = { day: string; total: string };

/**
 * A complete calendar day after the oldest recorded cash movement is an
 * observation candidate. A missing eligible row is ZERO RECORDED operating
 * flow; it is not evidence that the shop was closed or reporting complete.
 * Keep the first partially observed day out of training and never include
 * today's incomplete day. Duplicates/out-of-window or malformed database
 * amounts fail closed rather than silently fabricating a zero.
 */
export function buildOperatingCashSeries(
  firstDay: string, endDay: string, firstRecordedDay: string,
  movements: readonly DailyCashTotal[],
) {
  const from = parseCalendarDay(firstDay);
  const to = parseCalendarDay(endDay);
  if (!from || !to || !parseCalendarDay(firstRecordedDay) ||
      firstRecordedDay >= endDay || +to <= +from ||
      (+to - +from) / DAY_MS > 90) return null;

  const byDay = new Map<string, { total: string; nonzero: boolean }>();
  for (const row of movements) {
    if (!parseCalendarDay(row.day) || row.day < firstDay || row.day >= endDay ||
        row.day < firstRecordedDay || byDay.has(row.day)) return null;
    const amount = readCashFlowValue(row.total);
    if (amount === null) return null;
    byDay.set(row.day, { total: row.total, nonzero: !amount.isZero() });
  }
  const values: string[] = [];
  let recordedDays = 0;
  let nonzeroDays = 0;
  for (let day = firstDay; day < endDay; day = addCalendarDays(day, 1)) {
    if (day <= firstRecordedDay) continue;
    const row = byDay.get(day);
    values.push(row?.total ?? "0");
    if (row) recordedDays++;
    if (row?.nonzero) nonzeroDays++;
  }
  return {
    values,
    observedDays: values.length,
    recordedDays,
    zeroFilledDays: values.length - recordedDays,
    nonzeroDays,
    forecastStart: addCalendarDays(endDay, 1),
  };
}
