import { expect, it } from "vitest";
import { ageCustomerDebt, creditDecision, creditDueOn } from "../../src/lib/customer-credit";

it("checks Decimal limit boundaries and requires explicit approval", () => {
  expect(creditDecision("0.1", "0.2", "0.30", "BLOCK", false)).toBe("ALLOW");
  expect(creditDecision("0.1", "0.21", "0.30", "BLOCK", true)).toBe("BLOCK");
  expect(creditDecision("0", "1", "0", "APPROVAL", false)).toBe("APPROVAL_REQUIRED");
  expect(creditDecision("0", "1", "0", "APPROVAL", true)).toBe("APPROVED");
  expect(creditDecision("0", "1", "0", "WARN", false)).toBe("WARN");
});

it("uses Istanbul dates, applies linked returns and distinguishes unknown maturity", () => {
  expect(creditDueOn(new Date("2026-12-17T21:00:00Z"), 1)?.toISOString()).toBe("2026-12-19T00:00:00.000Z");
  const buckets = ageCustomerDebt([
    { type: "CREDIT_SALE", saleId: "legacy", amount: "20", dueOn: null },
    { type: "CREDIT_SALE", saleId: "dated", amount: "30", dueOn: new Date("2026-11-18") },
    { type: "PAYMENT", saleId: null, amount: "-5", dueOn: null },
    { type: "SALE_RETURN", saleId: "dated", amount: "-10", dueOn: null },
  ], "35", new Date("2026-12-17T21:00:00Z"));
  expect(buckets.map(value => value.toString())).toEqual(["0", "20", "0", "0", "0", "15"]);
});
