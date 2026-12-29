import Decimal from "decimal.js";
import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { BULK_PRICE_LIMIT, bulkPricePreview, validateBulkPricingInput, type BulkPricingInput } from "@/lib/bulk-pricing";

const base: BulkPricingInput = { all: "1", category: "", supplier: "", mode: "change", percent: "10", rounding: "0.01" };

function product(id: string, salePrice = "10.00", purchasePrice = "5.00", updatedAt = "2026-12-29T10:00:00.000Z") {
  return {
    id, name: "Test " + id, salePrice: new Decimal(salePrice), purchasePrice: new Decimal(purchasePrice),
    vatRate: new Decimal(20), updatedAt: new Date(updatedAt), inventory: null,
  };
}

function mockTx(products: ReturnType<typeof product>[]) {
  const findMany = vi.fn(async () => products);
  return { tx: { product: { findMany } } as unknown as Prisma.TransactionClient, findMany };
}

describe("bulk price review", () => {
  it("only allows all active products after explicit opt-in and accepts a 20,000 product catalog", async () => {
    expect(() => validateBulkPricingInput({ ...base, all: "" })).toThrow("INVALID_BULK_PRICE");
    const { tx, findMany } = mockTx(Array.from({ length: 101 }, (_, index) => product(String(index))));
    const preview = await bulkPricePreview(tx, "store-a", base);
    expect(preview.rows).toHaveLength(101);
    expect(preview.rows[100].next).toBe("11.00");
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { storeId: "store-a", active: true },
      take: BULK_PRICE_LIMIT + 1,
    }));
  });

  it("applies category, supplier, selected products and price range as intersecting scoped filters", async () => {
    const { tx, findMany } = mockTx([product("a")]);
    await bulkPricePreview(tx, "store-a", {
      ...base, all: "", category: "category-a", supplier: "supplier-a", ids: ["a", "a", "b"], minPrice: "4.00", maxPrice: "18.00",
    });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        storeId: "store-a", active: true, categoryId: "category-a",
        purchaseItems: { some: { purchase: { storeId: "store-a", supplierId: "supplier-a" } } },
        id: { in: ["a", "b"] }, salePrice: { gte: "4", lte: "18" },
      },
    }));
    expect(() => validateBulkPricingInput({ ...base, minPrice: "18", maxPrice: "4" })).toThrow("INVALID_BULK_PRICE");
    expect(() => validateBulkPricingInput({ ...base, ids: Array.from({ length: 101 }, (_, i) => String(i)) })).toThrow("INVALID_BULK_PRICE");
  });

  it("calculates precise fixed changes, margin and change percent, skipping invalid sale prices", async () => {
    const { tx } = mockTx([product("a", "10.00"), product("b", "1.00")]);
    const preview = await bulkPricePreview(tx, "store-a", { ...base, mode: "amount", percent: "-1.50", rounding: "0.05" });
    expect(preview.rows[0]).toMatchObject({ previous: "10.00", next: "8.50", cost: "5", oldMargin: "40.00", newMargin: "29.41", change: "-15.00" });
    expect(preview.rows[1].next).toBeNull();
    const margin = await bulkPricePreview(tx, "store-a", { ...base, mode: "margin", percent: "25" });
    expect(margin.rows[0]).toMatchObject({ next: "8.00", newMargin: "25.00" });
  });

  it("binds the fingerprint to tenant, rule, exact reviewed rows and product revision", async () => {
    const { tx } = mockTx([product("a")]);
    const original = await bulkPricePreview(tx, "store-a", base);
    expect((await bulkPricePreview(tx, "store-a", base)).fingerprint).toBe(original.fingerprint);
    expect((await bulkPricePreview(tx, "store-b", base)).fingerprint).not.toBe(original.fingerprint);
    expect((await bulkPricePreview(tx, "store-a", { ...base, percent: "20" })).fingerprint).not.toBe(original.fingerprint);
    const changed = mockTx([product("a", "10.00", "5.00", "2026-12-29T10:01:00.000Z")]);
    expect((await bulkPricePreview(changed.tx, "store-a", base)).fingerprint).not.toBe(original.fingerprint);
  });
});
