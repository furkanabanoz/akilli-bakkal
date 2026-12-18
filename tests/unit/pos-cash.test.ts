import { expect, it } from "vitest";
import { cashSuggestions, cashDifference } from "../../src/lib/pos-cash";

it("suggests exact cash and common rounded tender amounts", () => {
  expect(cashSuggestions("137.50")).toEqual(["137.50", "150.00", "200.00", "300.00", "500.00"]);
  expect(cashSuggestions("200")).toEqual(["200.00", "300.00", "500.00"]);
  expect(cashSuggestions("0")).toEqual([]);
});
it("calculates exact change and rejects insufficient or invalid tender", () => {
  expect(cashDifference("137.50", "150")).toEqual({ valid: true, change: "12.50", shortage: "0.00" });
  expect(cashDifference("30", "29,90")).toEqual({ valid: true, change: "0.00", shortage: "0.10" });
  expect(cashDifference("30", "-1").valid).toBe(false);
  expect(cashDifference("30", "30.001").valid).toBe(false);
});
