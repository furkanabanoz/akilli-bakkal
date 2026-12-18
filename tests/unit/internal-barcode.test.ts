import { expect, it } from "vitest";
import { internalBarcode, retailBarcodeModules } from "../../src/lib/label-barcode";

it("prints internal codes including leading zeros and rejects a bad check digit", () => {
  const code = internalBarcode("0000000001");
  expect(code).toBe("2000000000015");
  expect(retailBarcodeModules(code)).toHaveLength(95);
  expect(retailBarcodeModules("2000000000016")).toBeNull();
  expect(() => internalBarcode("short")).toThrow();
});
