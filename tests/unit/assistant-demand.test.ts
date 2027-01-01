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

  it("keeps the entire final holdout independent of model selection and refitting", () => {
    const training = Array.from({ length: 56 }, (_, index) => String(index % 7 + 1));
    const unchanged = estimateDemand([...training, ...Array<string>(7).fill("4")], false)!;
    const changed = estimateDemand([...training, ...Array<string>(7).fill("30")], false)!;
    // The final seven observations are not eligible to pick the family, score
    // the family, or alter ANY prediction in the fixed-origin holdout.
    expect(changed.method).toBe(unchanged.method);
    expect(changed.evidence.selectionError).toBe(unchanged.evidence.selectionError);
    expect(changed.validation.expected).toBe(unchanged.validation.expected);
    expect(changed.validation.observed).toBe("210.000");
    expect(changed.evidence.quality).toBe("LOW");
    expect(changed.evidence.holdoutBias?.startsWith("-")).toBe(true);
    expect(changed.evidence.holdoutDays).toBe(7);
    expect(changed.daily).not.toBe(unchanged.daily); // final fit uses all known data
  });

  it("reports strong held-out evidence only with enough stable observations", () => {
    const short = estimateDemand(Array<string>(21).fill("5"), true)!;
    const stable = estimateDemand(Array<string>(77).fill("5"), true)!;
    expect(short.evidence.quality).toBe("LOW");
    expect(stable.evidence).toMatchObject({
      quality: "HIGH", observedDays: 77, holdoutDays: 7, positiveDays: 77,
      holdoutWape: "0.0", holdoutBias: "0.0", selectionWape: "0.0", baselineError: "0.000",
      modelError: "0.000",
    });
    expect(stable.evidence.horizonBands.every(band => band.method === "ROLLING_FULL_WINDOW")).toBe(true);
    expect(short.evidence.horizonBands.find(band => band.days === 30)).toMatchObject({
      method: "SCALED_SHORTER_WINDOW", sampleDays: 7,
    });
  });

  it("does not promote a volatile training history simply because the final week looks good", () => {
    const training = Array.from({ length: 56 }, (_, index) => index % 2 ? "100" : "0");
    const result = estimateDemand([...training, ...Array<string>(7).fill("50")], false)!;
    expect(Number(result.evidence.holdoutWape)).toBeLessThanOrEqual(25);
    expect(Number(result.evidence.selectionWape)).toBeGreaterThan(65);
    expect(result.evidence.quality).toBe("LOW");
  });

  it("bounds pathological history and daily quantity input", () => {
    expect(estimateDemand(Array<string>(367).fill("2"), true)).toBeNull();
    expect(estimateDemand([...Array<string>(20).fill("2"), "1e50"], false)).toBeNull();
  });

  it("does not manufacture a relative error percentage from zero held-out sales", () => {
    const result = estimateDemand([...Array<string>(49).fill("3"), ...Array<string>(7).fill("0")], false)!;
    expect(result.evidence).toMatchObject({
      quality: "LOW", holdoutWape: null, holdoutBias: null,
      modelError: "3.000", baselineError: "3.000",
    });
    expect(result.horizons[0]).toEqual({ days: 7, expected: "0.000", low: "0.000", high: "21.000" });
  });

  it("selects a damped trend when pre-holdout rolling errors demonstrate a gain", () => {
    const result = estimateDemand(Array.from({ length: 70 }, (_, index) => String(index + 10)), false)!;
    expect(result.method).toBe("Sönümlü eğilim");
    expect(Number(result.evidence.modelError)).toBeLessThan(Number(result.evidence.baselineError));
    expect(Number(result.horizons[2].expected)).toBeLessThan(30 * (80 + 30));
    expect(Number(result.horizons[2].low)).toBeLessThanOrEqual(Number(result.horizons[2].expected));
    expect(Number(result.horizons[2].high)).toBeGreaterThanOrEqual(Number(result.horizons[2].expected));
  });

  it("never treats gapped stocked observations as a contiguous calendar window", () => {
    const days = Array.from({ length: 35 }, (_, index) => addCalendarDays("2026-02-01", index * 2));
    const result = estimateDemand(days.map(() => "3"), false, { days, forecastStart: "2026-04-15" })!;
    expect(result.evidence).toMatchObject({ holdoutContiguous: false, recentCalendarGapDays: 4, quality: "LOW" });
    expect(result.evidence.horizonBands).toEqual([7, 14, 30].map(days => expect.objectContaining({
      days, method: "SCALED_SHORTER_WINDOW", sampleDays: 1,
    })));
  });

  it("refuses malformed or unsorted forecast calendars without inventing weekdays", () => {
    const days = Array.from({ length: 21 }, (_, day) => addCalendarDays("2026-02-01", day));
    const values = days.map(() => "2");
    expect(estimateDemand(values, true, { days: days.slice(0, -1), forecastStart: "2026-03-01" })).toBeNull();
    expect(estimateDemand(values, true, { days: days.toReversed(), forecastStart: "2026-03-01" })).toBeNull();
    expect(estimateDemand(values, true, { days, forecastStart: "2026-02-21" })).toBeNull();
    expect(estimateDemand(values, true, { days: [...days.slice(0, -1), "2026-02-30"], forecastStart: "2026-03-01" })).toBeNull();
  });

  it("does not infer high confidence from a single late spike", () => {
    const values = Array<string>(35).fill("0");
    values[34] = "100";
    const result = estimateDemand(values, true)!;
    expect(result.evidence).toMatchObject({ quality: "LOW", positiveDays: 1, holdoutWape: "100.0", holdoutBias: "-100.0" });
    expect(Number(result.horizons[2].high) - Number(result.horizons[2].low)).toBeGreaterThan(100);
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
