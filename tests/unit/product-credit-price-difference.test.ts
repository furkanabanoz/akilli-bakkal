import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { calculateProductCreditPriceDifference } from "@/lib/product-credit/price-difference";
const d = (s: string) => new Prisma.Decimal(s);
describe("product credit price difference", () => {
  it.each([
    ["300","420","20","120.00","100.00","20.00"],
    ["300","240","20","-60.00","-50.00","-10.00"],
    ["300","300","20","0.00","0.00","0.00"],
    ["10","10.01","20","0.01","0.01","0.00"],
    ["10","12","0","2.00","2.00","0.00"],
  ])("splits gross difference exactly (%s, %s, %s)", (original, collected, rate, gross, net, vat) => {
    const result = calculateProductCreditPriceDifference(d(original), d(collected), d(rate));
    expect(result.gross.toFixed(2)).toBe(gross);
    expect(result.net.toFixed(2)).toBe(net);
    expect(result.vat.toFixed(2)).toBe(vat);
    expect(result.net.plus(result.vat).eq(result.gross)).toBe(true);
  });
  it.each(["-1","101","NaN","Infinity","1.001"])("rejects invalid VAT %s", rate => {
    expect(() => calculateProductCreditPriceDifference(d("10"), d("12"), d(rate))).toThrow();
  });
});
