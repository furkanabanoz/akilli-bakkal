import { describe, expect, it } from "vitest";
import { compareSupplierOptions } from "@/lib/smart-assistant/supplier-comparison";

const prices = [
  { productId: "product", supplierId: "cheap", netUnitCost: "10.000001" },
  { productId: "product", supplierId: "reliable", netUnitCost: "12.000001" },
  { productId: "product", supplierId: "zero", netUnitCost: "0" },
  { productId: "alone", supplierId: "cheap", netUnitCost: "100" },
];

describe("advisory supplier comparison", () => {
  it("can rank a reliable supplier above the cheapest without losing exact price differences", () => {
    const result = compareSupplierOptions(prices, new Map([
      ["cheap", { dated: 10, onTime: 3, averageDays: 5 }],
      ["reliable", { dated: 8, onTime: 8, averageDays: 2 }],
    ]));
    expect(result.map(item => [item.row.supplierId, item.suggested])).toEqual([
      ["reliable", true], ["cheap", false],
    ]);
    expect(result[1].saving.toString()).toBe("2");
  });

  it("does not imply that missing or sparse delivery evidence is poor delivery", () => {
    const result = compareSupplierOptions(prices, new Map([
      ["cheap", { dated: 2, onTime: 2, averageDays: 1 }],
      ["reliable", { dated: 3, onTime: 3, averageDays: 2 }],
    ]));
    expect(result.some(item => item.suggested)).toBe(false);
    expect(result.find(item => item.row.supplierId === "cheap")?.score).toBeNull();
  });
});
