const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export const DAY_MS = 86_400_000;

export function istanbulDateKey(date: Date): string {
  const parts = formatter.formatToParts(date);
  const read = (type: string) => parts.find(part => part.type === type)?.value;
  return `${read("year")}-${read("month")}-${read("day")}`;
}

export function parseCalendarDay(key: string): Date | null {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(key)) return null;
  const date = new Date(key + "T00:00:00Z");
  return Number.isFinite(+date) &&
    date.toISOString().slice(0, 10) === key ? date : null;
}

export function addCalendarDays(key: string, days: number): string {
  const date = parseCalendarDay(key);
  if (!date || !Number.isSafeInteger(days)) {
    throw new RangeError("Invalid calendar day or offset");
  }
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function istanbulDayStart(key: string): Date {
  if (!parseCalendarDay(key)) {
    throw new RangeError("Invalid calendar day");
  }
  return new Date(key + "T00:00:00+03:00");
}

export function istanbulTodayStart(now: Date): Date {
  return istanbulDayStart(istanbulDateKey(now));
}

export function istanbulWeekdayIndex(key: string): number {
  const date = parseCalendarDay(key);
  if (!date) throw new RangeError("Invalid calendar day");
  return (date.getUTCDay() + 6) % 7;
}
