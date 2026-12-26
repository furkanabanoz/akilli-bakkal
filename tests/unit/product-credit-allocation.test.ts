import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { allocateProductCredit } from "@/lib/product-credit/allocation";

const d = (v: string) => new Prisma.Decimal(v);

describe("product credit principal allocation", () => {
  it("allocates four of ten units", () => {
    const result = allocateProductCredit(d("10"), d("300"), d("4"));
    expect(result.originalAmount.toFixed(2)).toBe("120.00");
    expect(result.remainingQuantity.toString()).toBe("6");
    expect(result.remainingOriginalAmount.toFixed(2)).toBe("180.00");
  });
  it("conserves every cent across successive partial payments", () => {
    let q = d("3"), balance = d("100"), paid = d("0");
    for (let i = 0; i < 3; i++) {
      const result = allocateProductCredit(q, balance, d("1"));
      q = result.remainingQuantity;
      balance = result.remainingOriginalAmount;
      paid = paid.plus(result.originalAmount);
    }
    expect(q.isZero()).toBe(true);
    expect(balance.isZero()).toBe(true);
    expect(paid.toFixed(2)).toBe("100.00");
  });
  it("handles weighted products", () => {
    const result = allocateProductCredit(d("1.250"), d("50"), d("0.125"));
    expect(result.originalAmount.toFixed(2)).toBe("5.00");
    expect(result.remainingQuantity.toString()).toBe("1.125");
  });
  it.each(["0", "-1", "11", "0.0001", "NaN", "Infinity"])("rejects invalid quantity %s", value => {
    expect(() => allocateProductCredit(d("10"), d("300"), d(value))).toThrow();
  });
  it("rejects negative principal", () => {
    expect(() => allocateProductCredit(d("10"), d("-1"), d("1"))).toThrow();
  });
});
