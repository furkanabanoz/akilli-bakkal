import { expect, it } from "vitest";
import { calculateSalePayment, calculateSaleTotals } from "../../src/lib/sale-calculator";

it("keeps product-specific discounts on their original VAT and return lines", () => {
  const items = [
    { productId: "a", unitPrice: "10", quantity: 3, campaignDiscount: "10" },
    { productId: "b", unitPrice: "20", quantity: 1 },
  ];
  expect(calculateSaleTotals(items, "2")).toMatchObject({
    subtotal: "50.00", discountTotal: "12.00", total: "38.00",
    lines: [{ discountAmount: "11.00", lineTotal: "19.00" }, { discountAmount: "1.00", lineTotal: "19.00" }],
  });
  expect(() => calculateSaleTotals(items, "40.01")).toThrow("DISCOUNT_EXCEEDS_TOTAL");
  expect(() => calculateSaleTotals([{ ...items[0], campaignDiscount: "30.01" }], "0")).toThrow("INVALID_CAMPAIGN_DISCOUNT");
});

it("accepts zero cash without a cash movement on a fully discounted sale", () => {
  const totals = calculateSaleTotals([{ productId: "a", unitPrice: "10", quantity: 1, campaignDiscount: "10" }], "0");
  expect(calculateSalePayment(totals.total, "CASH", "0")).toMatchObject({ cashAmount: "0.00", changeDue: "0.00" });
  expect(() => calculateSalePayment(totals.total, "CASH", "10")).toThrow("UNEXPECTED_CASH_RECEIVED");
});
