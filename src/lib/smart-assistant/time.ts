const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const offsetFormatter = new Intl.DateTimeFormat("en", {
  timeZone: "Europe/Istanbul",
  timeZoneName: "longOffset",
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
  const midnight = parseCalendarDay(key);
  if (!midnight) {
    throw new RangeError("Invalid calendar day");
  }
  const offset = (date: Date) => {
    const zone = offsetFormatter.formatToParts(date).find(part => part.type === "timeZoneName")?.value;
    if (zone === "GMT") return 0;
    const parts = zone?.match(/^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!parts) throw new RangeError("Invalid Istanbul time zone offset");
    const [, sign, hours, minutes, seconds = "0"] = parts;
    return (sign === "-" ? -1 : 1) * (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000;
  };
  const guess = new Date(+midnight - offset(midnight));
  return new Date(+midnight - offset(guess));
}

export function istanbulDayBounds(key: string) {
  return { from: istanbulDayStart(key), to: istanbulDayStart(addCalendarDays(key, 1)) };
}

export function istanbulTodayStart(now: Date): Date {
  return istanbulDayStart(istanbulDateKey(now));
}

export function istanbulWeekdayIndex(key: string): number {
  const date = parseCalendarDay(key);
  if (!date) throw new RangeError("Invalid calendar day");
  return (date.getUTCDay() + 6) % 7;
}
