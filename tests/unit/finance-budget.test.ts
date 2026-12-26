import Decimal from "decimal.js";
import { expect, it } from "vitest";
import { calculateLiquidityScenario as calculate, safePurchaseLimit, summarizeFixedBudgets } from "../../src/lib/smart-assistant/finance-budget";

const d = (n: number | string) => new Decimal(n);

it("separates three liquidity scenarios", () => {
  const r = calculate(d(10000), d(2000), d(1000), d(3000));
  expect(r.committed?.toString()).toBe("8000");
  expect(r.scenario?.toString()).toBe("9000");
  expect(r.conservative?.toString()).toBe("6000");
});

it("does not spend expected receipts", () => {
  expect(calculate(d(10000), d(2000), d(5000), d(3000))
    .purchaseCapacity?.toString()).toBe("5000");
});

it("preserves negative cash risk", () => {
  const r = calculate(d(1000), d(2000), d(0), d(500));
  expect(r.conservative?.toString()).toBe("-1500");
  expect(r.purchaseCapacity?.toString()).toBe("0");
});

it("preserves unknown balances", () => {
  expect(calculate(null, d(0), d(0), d(0)))
    .toEqual({ committed: null, scenario: null, conservative: null, purchaseCapacity: null, stress: null });
});

it("preserves unknown receipts", () => {
  expect(calculate(d(100), d(20), null, d(10)).scenario).toBeNull();
});

it("preserves unknown expenses", () => {
  const r = calculate(d(100), d(20), d(10), null);
  expect(r.conservative).toBeNull();
  expect(r.purchaseCapacity).toBeNull();
});

it("preserves decimal precision", () => {
  expect(calculate(d("0.3"), d("0.1"), d("0.2"), d("0.1"))
    .conservative?.toString()).toBe("0.3");
});

it("handles zero balances", () => {
  expect(calculate(d(0), d(0), d(0), d(0))
    .conservative?.toString()).toBe("0");
});

it("subtracts the cash reserve", () => {
  expect(safePurchaseLimit(d(5000), d(2000))?.toString()).toBe("3000");
});

it("never produces a negative purchase limit", () => {
  expect(safePurchaseLimit(d(1000), d(2000))?.toString()).toBe("0");
});

it("blocks incomplete payment coverage", () => {
  expect(safePurchaseLimit(d(5000), d(1000), true)).toBeNull();
});

it("blocks unknown purchase capacity", () => {
  expect(safePurchaseLimit(null, d(1000))).toBeNull();
});

it("blocks unknown reserves", () => {
  expect(safePurchaseLimit(d(5000), null)).toBeNull();
});

it("rejects invalid monetary values", () => {
  for (const value of ["NaN", "Infinity", "-1"]) {
    expect(safePurchaseLimit(d(value), d(0))).toBeNull();
    expect(safePurchaseLimit(d(5000), d(value))).toBeNull();
  }
});

it("accepts a zero reserve", () => {
  expect(safePurchaseLimit(d(5000), d(0))?.toString()).toBe("5000");
});

const budgets = [
  { month: "2026-12", planned: "5000", spent: "2000" },
  { month: "2027-01", planned: "6000", spent: "0" },
];

it("subtracts recorded expenses from remaining budgets", () => {
  const r = summarizeFixedBudgets(budgets, "2026-12", "2026-12");
  expect(r.current.toString()).toBe("3000");
  expect(r.spent.toString()).toBe("2000");
});

it("separates current and future months", () => {
  const r = summarizeFixedBudgets(budgets, "2026-12", "2027-01");
  expect(r.current.toString()).toBe("3000");
  expect(r.future.toString()).toBe("6000");
  expect(r.total.toString()).toBe("9000");
});

it("does not prorate undated future expenses", () => {
  expect(summarizeFixedBudgets(budgets, "2026-12", "2027-01")
    .future.toString()).toBe("6000");
});

it("prorates the final month only for an explicitly dated forecast", () => {
  const projection = summarizeFixedBudgets(budgets, "2026-12", "2027-01", "2027-01-04");
  expect(projection.current.toFixed(2)).toBe("3000.00");
  expect(projection.future.toFixed(2)).toBe("774.19");
});

it("detects category overruns independently", () => {
  const r = summarizeFixedBudgets([
    { month: "2026-12", planned: "1000", spent: "1500" },
    { month: "2026-12", planned: "2000", spent: "500" },
  ], "2026-12", "2026-12");
  expect(r.overrun.toString()).toBe("500");
  expect(r.total.toString()).toBe("1500");
});

it("never produces a negative remaining budget", () => {
  const r = summarizeFixedBudgets([
    { month: "2026-12", planned: "100", spent: "300" },
  ], "2026-12", "2026-12");
  expect(r.total.toString()).toBe("0");
  expect(r.overrun.toString()).toBe("200");
});

it("handles an empty budget list", () => {
  expect(summarizeFixedBudgets([], "2026-12", "2027-01")
    .total.toString()).toBe("0");
});

it("rejects invalid budget values", () => {
  for (const planned of ["-1", "NaN", "Infinity"]) {
    expect(() => summarizeFixedBudgets([
      { month: "2026-12", planned, spent: "0" },
    ], "2026-12", "2026-12")).toThrow();
  }
});


it("calculates cash without expected receipts", () => {
  const r = calculate(d(10000), d(2000), d(5000), d(3000));
  expect(r.stress?.toString()).toBe("5000");
  expect(r.conservative?.toString()).toBe("10000");
});

it("detects a deficit hidden by expected receipts", () => {
  const r = calculate(d(1000), d(2000), d(5000), d(500));
  expect(r.stress?.toString()).toBe("-1500");
  expect(r.conservative?.toString()).toBe("3500");
  expect(r.purchaseCapacity?.toString()).toBe("0");
});

it("calculates stress even when receipts are unknown", () => {
  expect(calculate(d(100), d(20), null, d(10))
    .stress?.toString()).toBe("70");
});

it("does not assume unknown expenses are zero", () => {
  expect(calculate(d(100), d(20), d(10), null)
    .stress).toBeNull();
});

it("preserves unknown opening balances in stress tests", () => {
  expect(calculate(null, d(20), d(10), d(10))
    .stress).toBeNull();
});

it("preserves exact decimal precision in stress tests", () => {
  expect(calculate(d("0.3"), d("0.1"), d("0.2"), d("0.1"))
    .stress?.toString()).toBe("0.1");
});

it("keeps purchase capacity within nonnegative stress balance", () => {
  for (const balance of ["0", "100", "1000", "10000"]) {
    const r = calculate(d(balance), d(500), d(2000), d(300));
    expect(r.purchaseCapacity?.eq(Decimal.max(0, r.stress!)))
      .toBe(true);
  }
});

it.each([
  ["2026-13", "2027-01", undefined],
  ["2027-02", "2027-01", undefined],
  ["2026-12", "2027-01", "2027-02-01"],
  ["2026-12", "2027-02", "2027-02-29"],
] as const)("rejects invalid budget period %s %s %s", (from, to, end) => {
  expect(() => summarizeFixedBudgets(budgets, from, to, end)).toThrow(RangeError);
});

it("rejects malformed budget row months", () => {
  expect(() => summarizeFixedBudgets([{ month: "2027-00", planned: "1", spent: "0" }], "2026-12", "2027-01")).toThrow(RangeError);
});

it("prorates leap February correctly", () => {
  const r = summarizeFixedBudgets([{ month: "2028-02", planned: "2900", spent: "0" }], "2028-01", "2028-02", "2028-02-15");
  expect(r.future.toFixed(2)).toBe("1500.00");
});
