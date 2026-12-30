import { describe, expect, it } from "vitest";
import { parseInvoiceTable, parseInvoiceText, validateInvoiceRow, type InvoiceMatch } from "@/lib/purchase-import";

const match: InvoiceMatch = {
  product: { id: "p1", name: "Süt", unit: "PIECE", purchasePrice: 10, packages: [{ id: "box", name: "Koli", factor: "12" }] },
};
const sample = "Ürün adı;Barkod;Miktar;Birim alış fiyatı;KDV;Fiyat türü;İskonto\nSüt;00123;2;12,50;10;KDV hariç;1";
describe("purchase invoice import", () => {
  it("preserves leading zero barcodes and decimal comma and calculates tax after discount", () => {
    const [row] = parseInvoiceTable(parseInvoiceText(sample));
    expect(row.barcode).toBe("00123");
    const result = validateInvoiceRow(row, match);
    expect(result).toMatchObject({ total: "26.40", netUnitCost: "12.00", line: { quantity: "2", unitCost: "12.5", vatRate: "10", discountAmount: "1", priceIncludesVat: false } });
  });
  it("never guesses missing VAT or price type", () => {
    const [row] = parseInvoiceTable([["Ürün adı", "Miktar", "Birim alış fiyatı"], ["Süt", 2, 10]]);
    expect(validateInvoiceRow(row, match)).toHaveProperty("error");
  });
  it("rejects numeric Excel barcodes, duplicate columns, oversized tables, and unknown identity", () => {
    expect(() => parseInvoiceTable([["Barkod","Miktar","Birim fiyat"],[123, 1, 1]])).toThrow(/metin/);
    expect(() => parseInvoiceTable([["Barkod","Miktar","Adet","Birim fiyat"],["123","1","1","1"]])).toThrow(/birden fazla/);
    expect(() => parseInvoiceTable([["Barkod","Miktar","Birim fiyat"], ...Array.from({ length: 101 }, () => ["123","1","1"])])).toThrow(/100/);
    expect(validateInvoiceRow(parseInvoiceTable(parseInvoiceText(sample))[0], null)).toHaveProperty("error");
  });
  it("correctly handles gross prices and package quantity, never fractional base piece", () => {
    const [row] = parseInvoiceTable(parseInvoiceText(sample));
    expect(validateInvoiceRow({ ...row, quantity: "1", unitCost: "132", discountAmount: "0", priceType: "included" }, { ...match, packageId: "box" })).toMatchObject({ total: "132.00", netUnitCost: "10.00" });
    expect(validateInvoiceRow({ ...row, quantity: "0,5" }, match)).toHaveProperty("error");
    expect(validateInvoiceRow({ ...row, quantity: "0,5" }, { ...match, packageId: "box" })).toHaveProperty("error");
  });
  it("rejects ambiguous prices, zero amount, and out-of-range VAT", () => {
    const [row] = parseInvoiceTable(parseInvoiceText(sample));
    for (const patch of [{ unitCost: "1.250,50" }, { unitCost: "0" }, { vatRate: "101" }, { discountAmount: "1000" }]) expect(validateInvoiceRow({ ...row, ...patch }, match)).toHaveProperty("error");
  });
});
