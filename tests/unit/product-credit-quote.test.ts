import { describe, expect, it } from "vitest";
import { quoteProductCredit } from "../../src/lib/product-credit/quote";

const line = { id: "a", remainingQuantity: "10", currentUnitPrice: "40", unit: "PIECE" };

describe("product credit settlement quote", () => {
  it("uses current prices and remaining quantities", () => {
    expect(quoteProductCredit([line, { ...line, id: "b", remainingQuantity: "5", currentUnitPrice: "140" }]).total).toBe("1100.00");
  });
  it("rounds weighted products to cents", () => {
    expect(quoteProductCredit([{ ...line, unit: "KG", remainingQuantity: "0.125", currentUnitPrice: "12.36" }]).total).toBe("1.55");
  });
  it("rejects duplicate lines", () => {
    expect(() => quoteProductCredit([line, line])).toThrow("PRODUCT_CREDIT_DUPLICATE_LINE");
  });
  it.each(["0", "-1", "NaN", "1.5"])("rejects invalid piece quantity %s", remainingQuantity => {
    expect(() => quoteProductCredit([{ ...line, remainingQuantity }])).toThrow();
  });
  it("rejects invalid prices and overflow", () => {
    expect(() => quoteProductCredit([{ ...line, currentUnitPrice: "0" }])).toThrow();
    expect(() => quoteProductCredit([{ ...line, currentUnitPrice: "9999999999.99" }])).toThrow();
  });
});
