import { expect, it } from "vitest";
import { purchaseReturnAmounts } from "../../src/lib/purchase-return";

const line = { unit: "PIECE", quantity: "6", netAmount: "31", vatAmount: "6.20", lineTotal: "37.20" };

it("keeps all cents across partial package returns", () => {
  const parts = [0, 2, 4].map(q => purchaseReturnAmounts(line, String(q), "2"));
  expect(parts.map(p => p.net)).toEqual(["10.33", "10.34", "10.33"]);
  expect(parts.map(p => p.vat)).toEqual(["2.07", "2.06", "2.07"]);
  expect(parts.map(p => p.remaining)).toEqual(["4", "2", "0"]);
});

it("supports partial weights but rejects over-returns and unknown taxes", () => {
  expect(purchaseReturnAmounts({ ...line, unit: "KG" }, "5.5", "0,5").remaining).toBe("0");
  for (const q of ["0", "0.5", "-1", "2", "NaN"])
    expect(() => purchaseReturnAmounts(line, "5", q)).toThrow("RETURN_INVALID_QUANTITY");
  expect(() => purchaseReturnAmounts({ ...line, vatAmount: null }, "0", "1")).toThrow("RETURN_TAX_UNKNOWN");
  expect(() => purchaseReturnAmounts({ ...line, lineTotal: "37" }, "0", "1")).toThrow("RETURN_INVALID_TOTAL");
});
