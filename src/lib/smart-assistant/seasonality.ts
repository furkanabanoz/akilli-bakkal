import Decimal from "decimal.js";
import { addCalendarDays, istanbulWeekdayIndex } from "./time";

const holidays: Record<string, string> = {
  "01-01": "Yılbaşı",
  "04-23": "Ulusal Egemenlik ve Çocuk Bayramı",
  "05-01": "Emek ve Dayanışma Günü",
  "05-19": "Atatürk’ü Anma, Gençlik ve Spor Bayramı",
  "07-15": "Demokrasi ve Millî Birlik Günü",
  "08-30": "Zafer Bayramı",
  "10-29": "Cumhuriyet Bayramı",
};

// Turkey's published calendar. Leave unknown years blank rather than predicting
// religious observances using a civil Hijri conversion.
const ramadan: Record<string, readonly [string, string]> = {
  "2026": ["2026-02-19", "2026-03-19"],
  "2027": ["2027-02-08", "2027-03-08"],
};

export function weekdayGroups(days: readonly string[], until: number) {
  const groups = Array.from({ length: 7 }, (): number[] => []);
  for (let index = 0; index < until; index++) {
    groups[istanbulWeekdayIndex(days[index])].push(index);
  }
  return groups;
}

export function weekdayDemandProfile(days: readonly string[], quantities: readonly Decimal[]) {
  if (days.length < 28) return null;
  const groups = weekdayGroups(days, days.length);
  if (groups.some(group => group.length < 3)) return null;

  const baseline = Decimal.sum(...quantities).div(quantities.length);
  return groups.map((group, weekday) => ({
    weekday,
    days: group.length,
    index: Decimal.sum(...group.map(index => quantities[index]))
      .div(group.length).div(baseline).mul(100).toFixed(0),
  }));
}

export function monthlyDemandProfile(observations: readonly { day: string; quantity: string }[]) {
  if (observations.length < 180) return null;

  const months = new Map<string, { total: Decimal; days: number }>();
  const total = observations.reduce((sum, { day, quantity }) => {
    const month = day.slice(0, 7);
    const observed = months.get(month) ?? { total: new Decimal(0), days: 0 };
    observed.total = observed.total.plus(quantity);
    observed.days++;
    months.set(month, observed);
    return sum.plus(quantity);
  }, new Decimal(0));
  if (!total.gt(0)) return null;

  const baseline = total.div(observations.length);
  return {
    observedDays: observations.length,
    months: [...months.entries()]
      .filter(([, month]) => month.days >= 14)
      .map(([month, { total, days }]) => ({
        month,
        days,
        index: total.div(days).div(baseline).mul(100).toFixed(0),
      })),
  };
}

export function upcomingDemandCalendar(start: string, days: number) {
  const events: { day: string; label: string }[] = [];
  for (let index = 0; index < days; index++) {
    const day = addCalendarDays(start, index);
    const holiday = holidays[day.slice(5)];
    if (holiday) events.push({ day, label: holiday });

    const period = ramadan[day.slice(0, 4)];
    if (!period) continue;
    if (day === start && day > period[0] && day < period[1]) {
      events.push({ day, label: "Ramazan devam ediyor" });
    } else if (day === period[0]) {
      events.push({ day, label: "Ramazan başlangıcı" });
    } else if (day === period[1]) {
      events.push({ day, label: "Ramazan Bayramı arifesi" });
    } else if (day === addCalendarDays(period[1], 1)) {
      events.push({ day, label: "Ramazan Bayramı başlangıcı" });
    }
  }
  return events;
}
