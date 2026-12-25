import { describe, expect, it } from "vitest";
import { stockedDays, estimateDemand } from "@/lib/smart-assistant/demand";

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
});
