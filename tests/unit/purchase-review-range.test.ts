import { describe, expect, it } from "vitest";
import { purchaseReviewFilters, purchaseReviewHistoryHref, validPurchaseReviewRange } from "@/lib/purchase-review-range";

describe("historical purchase review", () => {
  it("uses Istanbul only for defaults and enforces exact inclusive calendar-day limits", () => {
    expect(purchaseReviewFilters(undefined, undefined, new Date("2026-12-30T21:30:00Z"))).toEqual({
      from: "2026-12-02", to: "2026-12-31", valid: true,
    });
    expect(validPurchaseReviewRange("2025-01-01", "2025-03-31")).toBe(true);
    expect(validPurchaseReviewRange("2025-01-01", "2025-04-01")).toBe(false);
    expect(validPurchaseReviewRange("2024-02-29", "2024-02-29")).toBe(true);
    expect(validPurchaseReviewRange("2025-02-29", "2025-03-01")).toBe(false);
    expect(validPurchaseReviewRange("2025-01-02", "2025-01-01")).toBe(false);
    expect(purchaseReviewFilters(["2025-01-01", "2025-01-02"], "2025-01-10").valid).toBe(false);
    expect(purchaseReviewFilters("", "2025-01-10").valid).toBe(false);
  });

  it("links to supplier and date history without wildcard invoice-number search", () => {
    const url = new URL(purchaseReviewHistoryHref("supplier-1", "2025-01-01"), "https://example.invalid");
    expect(url.pathname).toBe("/purchases");
    expect(url.searchParams.get("historySupplier")).toBe("supplier-1");
    expect(url.searchParams.get("from")).toBe("2025-01-01");
    expect(url.searchParams.get("to")).toBe("2025-01-01");
    expect(url.searchParams.has("q")).toBe(false);
    expect(url.hash).toBe("#purchase-history");
  });
});
