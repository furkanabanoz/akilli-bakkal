import { describe, expect, it } from "vitest";
import { comparePosStatementNet, parsePosStatementNet } from "@/lib/accounting/pos-comparison";

describe("POS external statement preview", () => {
  it("compares exact signed decimal amounts without binary rounding", () => {
    expect(comparePosStatementNet("1250.50", "1250,50")).toBe("0.00");
    expect(comparePosStatementNet("1000.00", "999,99")).toBe("0.01");
    expect(comparePosStatementNet("-50.00", "-40.25")).toBe("-9.75");
    expect(comparePosStatementNet("9999999999999999.99", "9999999999999999,98")).toBe("0.01");
    expect(comparePosStatementNet("1.00", "0")).toBe("1.00");
  });
  it("rejects ambiguous, overly precise, and nonnumeric input", () => {
    for (const value of ["", " ", "1.234,56", "1,234", "1e3", "Infinity", "+10", "1.", "12345678901234567", "1,2,3"]) {
      expect(parsePosStatementNet(value)).toBeNull();
    }
  });
});
