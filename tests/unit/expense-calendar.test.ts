import { describe, expect, it } from "vitest";
import {
  buildDenseDailyTotals,
  detectExpenseSpike,
} from "../../src/lib/smart-assistant/anomalies";

describe("Expense calendar history", () => {
  it("fills missing observation days with zero", () => {
    expect(buildDenseDailyTotals([
      { day: "2026-12-01", total: "500" },
      { day: "2026-12-04", total: "250" },
    ], "2026-12-01", "2026-12-05"))
      .toEqual(["500", "0", "0", "250"]);
  });

  it("uses half-open date ranges", () => {
    expect(buildDenseDailyTotals([
      { day: "2026-11-30", total: "100" },
      { day: "2026-12-01", total: "200" },
      { day: "2026-12-03", total: "300" },
    ], "2026-12-01", "2026-12-03"))
      .toEqual(["200", "0"]);
  });

  it("preserves Decimal precision", () => {
    expect(buildDenseDailyTotals([
      { day: "2026-12-01", total: "0.1" },
      { day: "2026-12-01", total: "0.2" },
    ], "2026-12-01", "2026-12-02"))
      .toEqual(["0.3"]);
  });

  it("handles year boundaries", () => {
    expect(buildDenseDailyTotals([], "2026-12-30", "2027-01-02"))
      .toEqual(["0", "0", "0"]);
  });

  it("handles leap days", () => {
    expect(buildDenseDailyTotals([], "2028-02-28", "2028-03-02"))
      .toEqual(["0", "0", "0"]);
  });

  it("rejects invalid calendar dates", () => {
    expect(buildDenseDailyTotals([], "2026-02-30", "2026-03-03"))
      .toBeNull();
  });

  it("rejects reversed and empty ranges", () => {
    expect(buildDenseDailyTotals([], "2026-12-02", "2026-12-01"))
      .toBeNull();
    expect(buildDenseDailyTotals([], "2026-12-01", "2026-12-01"))
      .toBeNull();
  });

  it("rejects oversized ranges", () => {
    expect(buildDenseDailyTotals([], "2020-01-01", "2026-01-01"))
      .toBeNull();
  });

  it("rejects malformed expense values", () => {
    for (const total of ["NaN", "Infinity", "-1", "invalid"]) {
      expect(buildDenseDailyTotals([
        { day: "2026-12-01", total },
      ], "2026-12-01", "2026-12-02")).toBeNull();
    }
  });

  it("does not treat sparse expenses as a reliable positive baseline", () => {
    const history = buildDenseDailyTotals([
      { day: "2026-12-01", total: "500" },
      { day: "2026-12-07", total: "500" },
    ], "2026-12-01", "2026-12-15");

    expect(history).toHaveLength(14);
    expect(detectExpenseSpike(history!, "5000")).toBeNull();
  });
});
