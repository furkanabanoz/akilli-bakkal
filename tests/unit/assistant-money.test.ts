import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import {
  formatTL,
  parseTurkishMoney,
  formatMoneyInput,
  parsePositiveQuantity,
  parseNonNegativeQuantity,
} from "@/lib/smart-assistant/money";

describe("Assistant money parsing", () => {
  it.each([
    ["0", "0.00"],
    ["500", "500.00"],
    ["12,5", "12.50"],
    ["12,50", "12.50"],
    ["12.50", "12.50"],
    ["1.000", "1000.00"],
    ["10.000", "10000.00"],
    ["1.250.000,75", "1250000.75"],
    [" 1250,50 ", "1250.50"],
    ["9999999999.99", "9999999999.99"],
    ["9.999.999.999,99", "9999999999.99"],
    ["0,01", "0.01"],
    ["1.000,00", "1000.00"],
    ["0001", "1.00"],
  ])("normalizes %s", (input, expected) => {
    expect(parseTurkishMoney(input)?.toFixed(2)).toBe(expected);
    expect(formatMoneyInput(input)).toBe(expected);
  });

  it.each([
    "", " ", "-1", "+10", "1e5", "10 TL",
    "0.125", "01.000", "1,234", "1,234.56",
    "1.234.56", "10.000.50", "10.000,505",
    "1.00,50", "10000000000", "99999999999",
    "10.000.000.000", null, undefined, 100,
    NaN, Infinity, {}, [], "1 000", "1,",
    "9".repeat(100),
  ])("rejects invalid money %s", input => {
    expect(parseTurkishMoney(input)).toBeNull();
    expect(formatMoneyInput(input)).toBeNull();
  });
});

describe("Assistant quantity parsing", () => {
  it.each([
    ["1", "1"],
    ["0,250", "0.25"],
    ["0.250", "0.25"],
    ["1.000", "1"],
    [" 12,5 ", "12.5"],
  ])("normalizes quantity %s", (input, expected) => {
    expect(parsePositiveQuantity(input)?.toString()).toBe(expected);
  });

  it.each([
    "0", "-1", "1.000,50", "0.0001",
    "100000000", "1e3",
  ])("rejects invalid positive quantity %s", input => {
    expect(parsePositiveQuantity(input)).toBeNull();
  });

  it("allows zero only for nonnegative quantities", () => {
    expect(parseNonNegativeQuantity("0")?.toString()).toBe("0");
    expect(parsePositiveQuantity("0")).toBeNull();
  });
});


describe("Assistant TL formatting", () => {
  it.each([
    ["0", "0,00 TL"], ["0.01", "0,01 TL"],
    ["12.5", "12,50 TL"], ["999.99", "999,99 TL"],
    ["1000", "1.000,00 TL"], ["1250000.75", "1.250.000,75 TL"],
    ["9999999999.99", "9.999.999.999,99 TL"],
    ["-0.01", "-0,01 TL"], ["-1250000.75", "-1.250.000,75 TL"],
    ["1.005", "1,01 TL"], ["-1.005", "-1,01 TL"],
    ["999.995", "1.000,00 TL"],
  ])("formats %s accurately", (input, expected) => {
    expect(formatTL(new Decimal(input))).toBe(expected);
  });
  it("preserves unknown amounts", () => {
    expect(formatTL(null)).toBe("Bilinmiyor");
  });
  it.each(["NaN", "Infinity", "-Infinity"])("does not display invalid financial value %s", input => {
    expect(formatTL(new Decimal(input))).toBe("Bilinmiyor");
  });
});
