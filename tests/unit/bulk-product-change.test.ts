import { describe, expect, it } from "vitest";
import { bulkActivationProblem, normalizeBulkProductChange } from "@/lib/bulk-product-change";

describe("bulk catalog input", () => {
  it("normalizes explicit changes while preserving unspecified fields", () => {
    expect(normalizeBulkProductChange({ ids: ["b", "a"], status: "active", salePrice: "125,50", vatRate: "0", minStock: "2,125" }))
      .toMatchObject({ ids: ["a", "b"], status: "active", salePrice: "125.50", vatRate: "0.00", minStock: "2.125", purchasePrice: undefined });
    expect(normalizeBulkProductChange({ ids: ["a"], status: "keep", categoryId: null }).categoryId).toBeNull();
  });
  it("rejects missing, duplicate, excessive or forged selections", () => {
    for (const ids of [[], ["a", "a"], ["a", 1], Array.from({length:20_001}, (_,i)=>String(i))])
      expect(() => normalizeBulkProductChange({ ids, status: "active" })).toThrow("INVALID_SELECTION");
    expect(() => normalizeBulkProductChange({ ids: ["a"], status: "keep" })).toThrow("NO_CHANGE");
    expect(() => normalizeBulkProductChange({ ids: ["a"], status: "DELETE" })).toThrow("INVALID_STATUS");
  });
  it("refuses invalid price, VAT, or precision", () => {
    for (const fields of [{salePrice:"0"}, {salePrice:"-1"}, {salePrice:"1e3"}, {vatRate:"100.01"}, {minStock:"1.1234"}, {purchasePrice:"NaN"}, {salePrice:"10000000000"}])
      expect(() => normalizeBulkProductChange({ ids:["a"], status:"active", ...fields })).toThrow("INVALID_NUMBER");
  });
  it("never quietly opens an incomplete product", () => {
    const valid = { name: "Valid product", salePrice: "50.00", purchasePrice: "0.00", vatRate: "0.00", minStock: "0.000", categoryValid: true };
    expect(bulkActivationProblem(valid)).toBeNull();
    expect(bulkActivationProblem({...valid, salePrice:"0.00"})).toContain("Satış fiyatı");
    expect(bulkActivationProblem({...valid, vatRate:"101"})).toContain("KDV");
    expect(bulkActivationProblem({...valid, categoryValid:false})).toContain("Kategori");
  });
});
