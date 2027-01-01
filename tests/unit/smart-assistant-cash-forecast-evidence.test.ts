import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { forecastDailyFlow, forecastFlowHorizon, readCashFlowValue } from "@/lib/smart-assistant/forecast";
import { buildOperatingCashSeries } from "@/lib/smart-assistant/cash-flow-series";

describe("operating cash flow forecast evidence", () => {
  it("separates model choice from later targets, including the skipped current day", () => {
    const baseline = Array.from({ length: 90 }, (_, index) => String(index % 7 + 1));
    // For 15 days with delay=1: lastOrigin=74, firstOrigin=30,
    // selectionEnd=44, evaluationStart=60. The latest selection target is
    // day index 59, and the first evaluation starts with only days <60.
    const changedHoldout = baseline.map((value, index) => index >= 60 ? "1000" : value);
    const normal = forecastFlowHorizon(baseline, 15, 1)!;
    const changed = forecastFlowHorizon(changedHoldout, 15, 1)!;
    expect(normal).toMatchObject({
      method: "previous-weekday", error: "0.00",
      evidence: {
        selectionWindows: 15, evaluationWindows: 15,
        independentEvaluationWindows: 1, selectionError: "0.00",
      },
    });
    expect(changed.method).toBe(normal.method);
    expect(changed.evidence.selectionError).toBe(normal.evidence.selectionError);
    expect(new Decimal(changed.error).gt(0)).toBe(true);
    expect(new Decimal(changed.high).minus(changed.low).gt(0)).toBe(true);
  });

  it("uses disjoint target coverage rather than treating overlapping windows as independent", () => {
    const series = Array<string>(90).fill("2");
    const week = forecastFlowHorizon(series, 7, 1)!;
    const month = forecastFlowHorizon(series, 30, 1)!;
    expect(week.evidence.evaluationWindows).toBeGreaterThan(week.evidence.independentEvaluationWindows);
    expect(week.evidence.independentEvaluationWindows).toBeGreaterThan(1);
    expect(month.evidence.evaluationWindows).toBeGreaterThan(1);
    expect(month.evidence.independentEvaluationWindows).toBe(1);
    expect(month.evidence.historyDays).toBe(90);
    expect(month.evidence.nonzeroDays).toBe(90);
    expect(month).toMatchObject({ value: "60.00", error: "0.00", low: "60.00", high: "60.00" });
  });

  it("requires separate complete target periods with the one-day delay included", () => {
    expect(forecastFlowHorizon(Array<string>(80).fill("2"), 30, 0)).toBeNull();
    expect(forecastFlowHorizon(Array<string>(81).fill("2"), 30, 0)?.value).toBe("60.00");
    // With delay=1, 82 days would leak the final selection actual into the
    // first holdout origin. The first admissible history is 83 days.
    expect(forecastFlowHorizon(Array<string>(82).fill("2"), 30, 1)).toBeNull();
    expect(forecastFlowHorizon(Array<string>(83).fill("2"), 30, 1)).toMatchObject({
      value: "60.00", evidence: { selectionWindows: 1, evaluationWindows: 1, independentEvaluationWindows: 1 },
    });
  });

  it("keeps signed net outflow, widens for independent errors, and rounds the envelope outward", () => {
    const values = Array.from({ length: 70 }, (_, index) => index < 50 ? "-2.53" : "-11.17");
    const result = forecastFlowHorizon(values, 15, 1)!;
    const value = new Decimal(result.value), low = new Decimal(result.low), high = new Decimal(result.high);
    expect(value.lt(0)).toBe(true);
    expect(low.lte(value)).toBe(true);
    expect(high.gte(value)).toBe(true);
    expect(new Decimal(result.evidence.worstAbsoluteError).gt(0)).toBe(true);
    expect(new Decimal(result.evidence.meanSignedError).lt(0)).toBe(true);
    expect(new Decimal(result.error).lte(result.evidence.worstAbsoluteError)).toBe(true);

    const exact = forecastDailyFlow(Array<string>(21).fill("-1.25"))!;
    expect(exact).toMatchObject({ method: "last-seven-mean", value: "-1.25", low: "-1.25", high: "-1.25", error: "0.00" });
    expect(exact.evidence.evaluationWindows).toBe(exact.evidence.independentEvaluationWindows);
  });

  it("can select a longer smoothing candidate based on past windows", () => {
    const alternating = Array.from({ length: 90 }, (_, index) => {
      const base = index % 7 + 1;
      return String(Math.floor(index / 7) % 2 ? base + 4 : base - 4);
    });
    const result = forecastFlowHorizon(alternating, 15, 0)!;
    expect(["last-fourteen-mean", "two-weekday-mean"]).toContain(result.method);
    expect(result.evidence.selectionWindows).toBeGreaterThan(1);
  });

  it("fails closed for malformed, nonfinite, excessive precision, or untrained history", () => {
    for (const invalid of ["", "NaN", "Infinity", "-Infinity", "1e999999999", "0x12", "12,34", " 2", "1.001", "999999999999999999999"]) {
      const values = Array<string>(90).fill("2");
      values[45] = invalid;
      expect(readCashFlowValue(invalid)).toBeNull();
      expect(forecastFlowHorizon(values, 7, 1)).toBeNull();
      expect(forecastDailyFlow(values)).toBeNull();
    }
    const sparse = [...Array<string>(80).fill("0"), ...Array<string>(10).fill("1")];
    expect(forecastFlowHorizon(sparse, 7, 1)).toBeNull();
    expect(forecastDailyFlow(sparse)).toBeNull();
    expect(forecastFlowHorizon(Array<string>(90).fill("0"), 7, 1)).toBeNull();
    expect(forecastFlowHorizon(Array<string>(90).fill("2"), 7, 2 as 0)).toBeNull();
  });

  it("uses the bounded most recent 90 calendar days", () => {
    const recent = Array<string>(90).fill("2");
    expect(forecastFlowHorizon([...Array<string>(400).fill("999"), ...recent], 30, 1))
      .toEqual(forecastFlowHorizon(recent, 30, 1));
  });
});

describe("Istanbul operating cash history coverage", () => {
  it("excludes the start's partial day and displays missing days separately from net-zero days", () => {
    expect(buildOperatingCashSeries("2026-12-27", "2027-01-03", "2026-12-28", [
      { day: "2026-12-28", total: "99.00" }, // known partial first recorded day
      { day: "2026-12-29", total: "0.00" }, // eligible recorded movement, net zero
      { day: "2026-12-31", total: "-2.25" },
      { day: "2027-01-02", total: "17.01" },
    ])).toEqual({
      values: ["0.00", "0", "-2.25", "0", "17.01"],
      observedDays: 5, recordedDays: 3, zeroFilledDays: 2, nonzeroDays: 2,
      forecastStart: "2027-01-04",
    });
  });

  it("includes the first day in the query range when earlier recorded cash evidence exists", () => {
    expect(buildOperatingCashSeries("2026-12-27", "2026-12-29", "2026-12-26", [
      { day: "2026-12-27", total: "-10.32" },
    ])).toMatchObject({
      observedDays: 2, recordedDays: 1, zeroFilledDays: 1, nonzeroDays: 1,
      values: ["-10.32", "0"], forecastStart: "2026-12-30",
    });
  });

  it("rejects ambiguous duplicate, invalid or future daily totals instead of replacing them", () => {
    for (const rows of [
      [{ day: "2026-12-29", total: "0" }],
      [{ day: "2026-12-27", total: "NaN" }],
      [{ day: "2026-12-27", total: "0" }, { day: "2026-12-27", total: "1" }],
      [{ day: "2026-12-26", total: "1" }],
      [{ day: "2026-12-00", total: "1" }],
    ]) expect(buildOperatingCashSeries("2026-12-27", "2026-12-29", "2026-12-26", rows)).toBeNull();
    expect(buildOperatingCashSeries("2026-12-27", "2026-12-29", "2026-12-30", [])).toBeNull();
    expect(buildOperatingCashSeries("2026-01-01", "2026-12-29", "2025-12-31", [])).toBeNull();
  });
});
