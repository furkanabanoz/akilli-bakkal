import { describe, expect, it } from "vitest";
import { calculatePackagePurchase, packageBaseQuantity, packageFactor } from "../../src/lib/packaging";

describe("base-unit packaging arithmetic", () => {
  it("converts cartons and weighted packs without binary floating-point or fractional pieces", () => {
    expect(packageBaseQuantity("2", "24", "PIECE").toString()).toBe("48");
    expect(packageBaseQuantity("3", "0.125", "KG").toString()).toBe("0.375");
    expect(packageBaseQuantity("1,0", "6", "PIECE").toString()).toBe("6");
    expect(() => packageFactor("0.5", "PIECE")).toThrow("PACKAGE_INVALID_FACTOR");
    expect(() => packageBaseQuantity("0", "6", "PIECE")).toThrow("PACKAGE_INVALID_COUNT");
    expect(() => packageBaseQuantity("1.5", "6", "PIECE")).toThrow("PACKAGE_INVALID_COUNT");
  });
  it("preserves a 31 TL pack total instead of recomputing 6 x rounded 5.17", () => {
    const result = calculatePackagePurchase({ count: "1", factor: "6", baseUnit: "PIECE", packageUnitCost: "31", vatRate: "0", priceIncludesVat: false, discountAmount: "0" });
    expect(result.quantity.toString()).toBe("6"); expect(result.unitCost.toString()).toBe("5.166667");
    expect(result.lineTotal.toString()).toBe("31"); expect(result.netAmount.toString()).toBe("31");
  });
  it("preserves package-level VAT, discounts and net base cost", () => {
    const result = calculatePackagePurchase({ count: "2", factor: "24", baseUnit: "PIECE", packageUnitCost: "120", vatRate: "20", priceIncludesVat: true, discountAmount: "24" });
    expect(result.quantity.toString()).toBe("48"); expect(result.lineTotal.toString()).toBe("216");
    expect(result.netAmount.toString()).toBe("180"); expect(result.vatAmount.toString()).toBe("36");
    expect(result.netUnitCost.toString()).toBe("3.75");
  });
  it("rejects zero, excessive, non-finite, oversized stock and excessive base prices", () => {
    for (const factor of ["0", "-1", "NaN", "10001", "0.0001"]) expect(() => packageFactor(factor, "KG")).toThrow();
    expect(() => packageBaseQuantity("999999999", "24", "PIECE")).toThrow("PACKAGE_STOCK_LIMIT");
    expect(() => calculatePackagePurchase({ count: "1", factor: "0.001", baseUnit: "KG", packageUnitCost: "9999999999.99", vatRate: "0", priceIncludesVat: false, discountAmount: "0" })).toThrow("PACKAGE_INVALID_PRICE");
  });
});
