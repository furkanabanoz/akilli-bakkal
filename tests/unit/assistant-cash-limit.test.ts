import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { cashAllowance } from "@/lib/smart-assistant/decision";

const d = (value: string | number) => new Decimal(value);

describe("Assistant cash allowance", () => {
  it("subtracts reserve and commitments", () => {
    expect(cashAllowance("10000", d(2000), d(3000))?.toString())
      .toBe("5000");
  });

  it("blocks spending from negative cash", () => {
    expect(cashAllowance("-1000", d(0), d(0))?.toString())
      .toBe("0");
  });

  it("never returns negative capacity", () => {
    expect(cashAllowance("100", d(200), d(300))?.toString())
      .toBe("0");
  });

  it("accepts explicit zero amounts", () => {
    expect(cashAllowance("100", d(0), d(0))?.toString())
      .toBe("100");
  });

  it("preserves decimal precision", () => {
    expect(cashAllowance("0.3", d("0.1"), d("0.1"))?.toString())
      .toBe("0.1");
  });

  it.each(["NaN", "Infinity", "-Infinity", "invalid", ""])(
    "rejects invalid cash %s", value => {
      expect(cashAllowance(value, d(0), d(0))).toBeNull();
    },
  );

  it.each(["-1", "NaN", "Infinity"])(
    "rejects invalid reserves and commitments %s", value => {
      expect(cashAllowance("100", d(value), d(0))).toBeNull();
      expect(cashAllowance("100", d(0), d(value))).toBeNull();
    },
  );

  it("rejects missing monetary information", () => {
    expect(cashAllowance(null, d(0), d(0))).toBeNull();
    expect(cashAllowance("100", null, d(0))).toBeNull();
    expect(cashAllowance("100", d(0), null)).toBeNull();
  });
});
