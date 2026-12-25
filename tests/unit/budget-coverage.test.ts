import { describe, expect, it } from "vitest";
import { assessBudgetCoverage } from "@/lib/smart-assistant/finance-budget";

describe("Fixed expense budget coverage", () => {
  const rows = (...months: string[]) =>
    months.map(month => ({ month }));

  it("rejects empty budget coverage", () => {
    expect(assessBudgetCoverage([], "2026-12", "2026-12"))
      .toEqual({ complete: false, missingMonths: ["2026-12"] });
  });

  it("accepts a configured current month", () => {
    expect(assessBudgetCoverage(rows("2026-12"), "2026-12", "2026-12"))
      .toEqual({ complete: true, missingMonths: [] });
  });

  it("detects missing future month across years", () => {
    expect(assessBudgetCoverage(rows("2026-12"), "2026-12", "2027-01"))
      .toEqual({ complete: false, missingMonths: ["2027-01"] });
  });

  it("accepts both months across years", () => {
    expect(assessBudgetCoverage(rows("2026-12", "2027-01"), "2026-12", "2027-01").complete)
      .toBe(true);
  });

  it("does not mistake duplicate rows for monthly coverage", () => {
    expect(assessBudgetCoverage(rows("2026-12", "2026-12"), "2026-12", "2027-01").complete)
      .toBe(false);
  });

  it("ignores months outside the requested period", () => {
    expect(assessBudgetCoverage(rows("2026-11"), "2026-12", "2026-12").complete)
      .toBe(false);
  });

  it.each([
    ["2026-13", "2027-01"],
    ["2027-01", "2026-12"],
    ["invalid", "2027-01"],
    ["2026-01", "2028-01"],
  ])("rejects invalid or unsupported ranges", (start, end) => {
    expect(assessBudgetCoverage([], start, end).complete).toBe(false);
  });
});
