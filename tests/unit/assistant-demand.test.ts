import { describe, expect, it } from "vitest";
import { stockedDays, estimateDemand } from "@/lib/smart-assistant/demand";
import { monthlyDemandProfile, upcomingDemandCalendar } from "@/lib/smart-assistant/seasonality";
import { addCalendarDays } from "@/lib/smart-assistant/time";

const day = 86_400_000;
const start = Date.UTC(2026, 11, 1);
const end = start + 3 * day;

describe("Assistant stock availability", () => {
  it("counts continuously stocked days", () => {
    expect(stockedDays(start, end, "10", []))
      .toEqual(new Set([start, start + day, start + 2 * day]));
  });

  it("excludes days with stockouts", () => {
    expect(stockedDays(start, end, "10", [
      { at: start + 1000, before: "10", after: "0", delta: "-10" },
      { at: start + day + 1000, before: "0", after: "5", delta: "5" },
    ])).toEqual(new Set([start + 2 * day]));
  });

  it("handles zero opening stock", () => {
    expect(stockedDays(start, end, "0", [])).toEqual(new Set());
  });

  it.each(["invalid", "-1", "NaN", "Infinity"])(
    "rejects invalid opening stock %s", opening => {
      expect(stockedDays(start, end, opening, [])).toBeNull();
    }
  );

  it.each([NaN, Infinity, start, start - day, start + 1, start + 367 * day])(
    "rejects invalid end timestamp %s", invalidEnd => {
      expect(stockedDays(start, invalidEnd, "10", [])).toBeNull();
    }
  );

  it("rejects broken movement continuity", () => {
    expect(stockedDays(start, end, "10", [
      { at: start + 1000, before: "9", after: "8", delta: "-1" },
    ])).toBeNull();
  });

  it("rejects incorrect movement arithmetic", () => {
    expect(stockedDays(start, end, "10", [
      { at: start + 1000, before: "10", after: "8", delta: "-1" },
    ])).toBeNull();
  });

  it("rejects malformed movement values", () => {
    expect(stockedDays(start, end, "10", [
      { at: start + 1000, before: "10", after: "invalid", delta: "-1" },
    ])).toBeNull();
  });

  it("rejects movements outside the observation window", () => {
    expect(stockedDays(start, end, "10", [
      { at: end, before: "10", after: "9", delta: "-1" },
    ])).toBeNull();
  });

  it("rejects out-of-order movements", () => {
    expect(stockedDays(start, end, "10", [
      { at: start + 2000, before: "10", after: "9", delta: "-1" },
      { at: start + 1000, before: "9", after: "8", delta: "-1" },
    ])).toBeNull();
  });
});

describe("Assistant demand forecasting", () => {
  it("uses weekday history without shifting the calendar over a stockout", () => {
    const days = Array.from({ length: 42 }, (_, day) => addCalendarDays("2026-02-02", day))
      .filter(day => day !== "2026-02-04");
    const values = days.map(day => new Date(day).getUTCDay() === 1 ? "20" : "1");
    expect(estimateDemand(values, true, { days, forecastStart: "2026-03-16" }))
      .toMatchObject({
        method: "Haftanın günü ortalaması",
        error: "0.000",
        horizons: [{ expected: "26" }, { expected: "52" }, { expected: "125" }],
      });
  });

  it("keeps a temporary in-day stockout out of the stocked sample", () => {
    expect(stockedDays(0, 86_400_000, "10", [
      { at: 1000, before: "10", after: "10", delta: "0", fullyStocked: false },
    ])).toEqual(new Set());
  });
  it("rejects insufficient history", () => {
    expect(estimateDemand(Array<string>(20).fill("2"), true)).toBeNull();
  });

  it("rejects all-zero demand", () => {
    expect(estimateDemand(Array<string>(35).fill("0"), true)).toBeNull();
  });

  it.each(["invalid", "-1", "NaN", "Infinity"])(
    "rejects invalid demand %s", value => {
      expect(estimateDemand([...Array<string>(34).fill("2"), value], true))
        .toBeNull();
    }
  );

  it("forecasts stable demand exactly", () => {
    expect(estimateDemand(Array<string>(35).fill("2"), true))
      .toMatchObject({
        daily: "2.000",
        error: "0.000",
        variabilityClass: "X",
        validation: { expected: "14.000", observed: "14.000" },
        horizons: [
          { days: 7, expected: "14", low: "14", high: "14" },
          { days: 14, expected: "28", low: "28", high: "28" },
          { days: 30, expected: "60", low: "60", high: "60" },
        ],
      });
  });

  it("preserves fractional product quantities", () => {
    expect(estimateDemand(Array<string>(35).fill("0.125"), false))
      .toMatchObject({
        daily: "0.125",
        horizons: [
          { days: 7, expected: "0.875" },
          { days: 14, expected: "1.750" },
          { days: 30, expected: "3.750" },
        ],
      });
  });

  it("classifies highly intermittent demand as Z", () => {
    const values = Array<string>(35).fill("0");
    values[34] = "100";
    expect(estimateDemand(values, true)?.variabilityClass).toBe("Z");
  });

  it("can select stock-adjusted intermittent demand from enough observed events", () => {
    const values = Array.from({ length: 46 }, (_, index) => index % 10 === 8 ? "10" : "0");
    const result = estimateDemand(values, false);
    expect(result?.method).toBe("Seyrek talep (Croston-SBA)");
    expect(result?.variabilityClass).toBe("Z");
  });
});

describe("Demand seasonality", () => {
  it("describes monthly history only after 180 stocked observations", () => {
    const observations = Array.from({ length: 181 }, (_, day) => ({
      day: addCalendarDays("2026-01-01", day),
      quantity: "3.25",
    }));
    expect(monthlyDemandProfile(observations.slice(0, 179))).toBeNull();
    expect(monthlyDemandProfile(observations)?.months).toContainEqual({ month: "2026-01", index: "100", days: 31 });
  });

  it("warns about verified special days while avoiding unknown religious dates", () => {
    expect(upcomingDemandCalendar("2026-03-18", 4)).toContainEqual({ day: "2026-03-20", label: "Ramazan Bayramı başlangıcı" });
    expect(upcomingDemandCalendar("2028-04-22", 3)).toEqual([{ day: "2028-04-23", label: "Ulusal Egemenlik ve Çocuk Bayramı" }]);
  });
});
