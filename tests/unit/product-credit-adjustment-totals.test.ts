import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { summarizeProductCreditAdjustments } from "@/lib/product-credit/adjustment-totals";
const d = (v: string) => new Prisma.Decimal(v);
const item = (o: string, c: string, v: string) => ({ originalAmount: d(o), collectedAmount: d(c), originalVatRate: d(v) });
describe("product credit adjustment totals", () => {
  it("requires a document even when price changes offset exactly", () => {
    const r = summarizeProductCreditAdjustments([item("100","120","20"),item("100","80","20")]);
    expect(r.netGrossDifference.toFixed(2)).toBe("0.00");
    expect(r.requiresDocument).toBe(true);
    expect(r.increase.gross.toFixed(2)).toBe("20.00");
    expect(r.decrease.gross.toFixed(2)).toBe("20.00");
  });
  it("keeps different VAT rates separate before aggregation", () => {
    const r = summarizeProductCreditAdjustments([item("100","220","20"),item("100","210","10"),item("100","40","20")]);
    expect(r.increase.net.toFixed(2)).toBe("200.00");
    expect(r.increase.vat.toFixed(2)).toBe("30.00");
    expect(r.decrease.net.toFixed(2)).toBe("50.00");
    expect(r.decrease.vat.toFixed(2)).toBe("10.00");
    expect(r.netGrossDifference.toFixed(2)).toBe("170.00");
  });
  it("does not require a document for unchanged prices", () => {
    expect(summarizeProductCreditAdjustments([item("100","100","20")]).requiresDocument).toBe(false);
  });
  it("preserves gross equals net plus VAT after rounding", () => {
    const r = summarizeProductCreditAdjustments([item("1","1.01","20"),item("2","1.99","10")]);
    for (const t of [r.increase,r.decrease]) expect(t.net.plus(t.vat).eq(t.gross)).toBe(true);
  });
  it("rejects invalid tax rates", () => {
    expect(() => summarizeProductCreditAdjustments([item("100","120","101")])).toThrow();
  });
});
