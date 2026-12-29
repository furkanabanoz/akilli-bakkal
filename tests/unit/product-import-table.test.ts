import { describe, expect, it } from "vitest";
import { hasBarcodeNameFirstRow, headerlessProductTable, parseBarcodeNameLines } from "@/lib/product-import-table";

describe("product import headerless lists", () => {
  it("preserves the first row and leading zeroes", () => {
    const rows = [["0012345678901", "Süt"], ["0000000000012", "Çay"]];
    expect(hasBarcodeNameFirstRow(rows)).toBe(true);
    expect(headerlessProductTable(rows)).toEqual([["Barkod", "Ürün adı"], ...rows]);
  });

  it("does not mistake headers for data or guess unlabelled prices and tax", () => {
    expect(hasBarcodeNameFirstRow([["Barkod", "Ürün adı"]])).toBe(false);
    expect(headerlessProductTable([["123", "Çay", "12,50", "10"]])[0]).toEqual(["Barkod", "Ürün adı", "Sütun 3", "Sütun 4"]);
  });

  it("reads plain copied lines without losing zeros and rejects ambiguous lines", () => {
    expect(parseBarcodeNameLines("0012345678901  Süt\n0000000000012  Çay 250 g")).toEqual([["0012345678901", "Süt"], ["0000000000012", "Çay 250 g"]]);
    expect(parseBarcodeNameLines("0012345678901 Süt\nEksik barkod")).toBeNull();
    expect(parseBarcodeNameLines("123 456")).toBeNull();
  });
});
