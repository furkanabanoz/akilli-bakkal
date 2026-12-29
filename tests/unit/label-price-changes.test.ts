import { describe, expect, it } from "vitest";
import { changedSalePriceProductIds } from "@/lib/label-price-changes";

describe("label changed-price scope", () => {
  it("only includes genuine retail price changes, deduplicates IDs and rejects malformed details", () => {
    const event = (id: string, previousSale: string, nextSale: string) => ({
      action: `PRODUCT_PRICE:${id}`, details: JSON.stringify({ previousSale, nextSale }),
    });
    expect(changedSalePriceProductIds([
      event("a","12.50","13.00"), event("b","5.00","5"), event("a","13.00","14.50"),
      event("c","7.00","invalid"), { action: "PRODUCT_PRICE:d", details: "bad json" },
      { action: "PRODUCT_IMPORT", details: JSON.stringify({ previousSale: "1", nextSale: "2" }) },
    ])).toEqual(["a"]);
  });
  it("isolates the exact reviewed bulk price operation", () => {
    const event = (id: string, batchId: string) => ({
      action: `PRODUCT_PRICE:${id}`, details: JSON.stringify({ previousSale: "10.00", nextSale: "11.00", batchId }),
    });
    expect(changedSalePriceProductIds([event("a", "batch1"), event("b", "batch2")], "batch1")).toEqual(["a"]);
  });
});
