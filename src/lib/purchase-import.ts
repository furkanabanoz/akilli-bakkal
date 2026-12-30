import Decimal from "decimal.js";
import Papa from "papaparse";
import { calculatePurchaseLine } from "@/lib/accounting/purchase-calculator";
import { calculatePackagePurchase, packageBaseQuantity } from "@/lib/packaging";

export const MAX_INVOICE_ROWS = 100;
export const MAX_INVOICE_FILE = 2 * 1024 * 1024;
export type InvoiceRow = {
  sourceRow: number;
  sourceUnit?: string;
  name: string;
  barcode: string;
  quantity: string;
  unitCost: string;
  vatRate: string;
  priceType: "" | "included" | "excluded";
  discountAmount: string;
};
export type InvoiceProduct = {
  id: string;
  name: string;
  unit: string;
  purchasePrice: number;
  packages: { id: string; name: string; factor: string }[];
};
export type InvoiceMatch = {
  product: InvoiceProduct;
  packageId?: string;
};
const aliases = {
  name: ["urun", "urunadi", "maladi", "product", "productname", "name"],
  barcode: ["barkod", "barkodno", "barkodnumarasi", "barcode", "ean", "gtin"],
  quantity: ["miktar", "adet", "quantity", "qty"],
  unitCost: ["birimalisfiyati", "alisfiyati", "birimfiyat", "unitcost", "unitprice"],
  vatRate: ["kdv", "kdvorani", "kdvyuzdesi", "vat", "vatrate"],
  priceType: ["fiyatturu", "kdvdahilharic", "pricetype"],
  discountAmount: ["iskonto", "iskontotutari", "discountamount"],
};
function normalized(s: string) {
  return s.trim().toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]/g, "");
}
export function parseInvoiceText(source: string): string[][] {
  if (source.length > MAX_INVOICE_FILE) throw new Error("En fazla 2 MB metin aktarılabilir.");
  const csv = Papa.parse<string[]>(source.replace(/^\uFEFF/, ""), {
    skipEmptyLines: "greedy", dynamicTyping: false, delimitersToGuess: [";", "\t", ",", "|"],
  });
  if (csv.errors.length) throw new Error("Dosyanın sütunları okunamadı. CSV veya Excel şablonunu kontrol edin.");
  return csv.data;
}
export function parseInvoiceTable(table: unknown[][]): InvoiceRow[] {
  const clean = table.filter(row => row.some(cell => String(cell ?? "").trim()));
  if (clean.length < 2 || clean.length > MAX_INVOICE_ROWS + 1) throw new Error("Başlık ve 1–100 fatura kalemi gerekli.");
  const headers = clean[0].map(cell => normalized(String(cell ?? "")));
  if (headers.length > 50 || clean.some(row => row.length > headers.length)) throw new Error("Sütun sayısı tutarsız.");
  const fields = Object.keys(aliases) as (keyof typeof aliases)[];
  const mapping = Object.fromEntries(fields.map(field => {
    const matches = headers.flatMap((header, i) => aliases[field].includes(header) ? [i] : []);
    if (matches.length > 1) throw new Error("Aynı alana ait birden fazla sütun var: " + field);
    return [field, matches[0] ?? -1];
  })) as Record<keyof typeof aliases, number>;
  if (mapping.name < 0 && mapping.barcode < 0) throw new Error("Ürün adı veya Barkod sütunu gerekli.");
  if (mapping.quantity < 0 || mapping.unitCost < 0) throw new Error("Miktar ve Birim alış fiyatı sütunları gerekli.");
  return clean.slice(1).map((cells, i) => {
    if (mapping.barcode >= 0 && typeof cells[mapping.barcode] === "number") throw new Error("Excel barkod sütununu metin biçiminde kaydedin; sayısal barkodlar güvenli değil.");
    const get = (field: keyof typeof aliases) => String(cells[mapping[field]] ?? "").trim();
    const name = get("name"), barcode = get("barcode");
    if (name.length > 200 || barcode.length > 100 || fields.some(field => get(field).length > 200)) throw new Error(`${i + 2}. satır çok uzun.`);
    const type = normalized(get("priceType"));
    return { sourceRow: i + 2, name, barcode, quantity: get("quantity"), unitCost: get("unitCost"),
      vatRate: get("vatRate").replace(/%/g, ""), priceType: ["kdvdahil", "dahil", "included"].includes(type) ? "included" : ["kdvharic", "haric", "excluded"].includes(type) ? "excluded" : "",
      discountAmount: get("discountAmount") || "0" };
  });
}
export function invoiceDecimal(value: string, precision: number) {
  // Ambiguous thousands separators are deliberately not interpreted.
  const text = value.trim().replace(",", ".");
  if (!new RegExp(`^\\d{1,9}(\\.\\d{1,${precision}})?$`).test(text)) return null;
  const amount = new Decimal(text);
  return amount.toFixed(amount.decimalPlaces());
}
export function validateInvoiceRow(row: InvoiceRow, match: InvoiceMatch | null) {
  if (!match) return { error: "Ürün eşleşmedi veya birden fazla sonuç var." } as const;
  const quantity = invoiceDecimal(row.quantity, 3), unitCost = invoiceDecimal(row.unitCost, 2),
    vatRate = invoiceDecimal(row.vatRate, 2), discountAmount = invoiceDecimal(row.discountAmount, 2);
  if (!quantity || !unitCost || vatRate === null || discountAmount === null || !row.priceType)
    return { error: "Miktar, birim fiyat, KDV ve fiyat türünü kontrol edin." } as const;
  const pack = match.packageId ? match.product.packages.find(p => p.id === match.packageId) : undefined;
  if (match.packageId && !pack) return { error: "Paket birimi geçersiz." } as const;
  try {
    const baseQty = pack ? packageBaseQuantity(quantity, pack.factor, match.product.unit) : new Decimal(quantity);
    if (baseQty.lte(0) || baseQty.gt("999999999.999") || baseQty.decimalPlaces() > 3 ||
        (match.product.unit === "PIECE" && !baseQty.isInteger()) || new Decimal(unitCost).lte(0))
      return { error: "Miktar veya alış fiyatı geçersiz." } as const;
    const calculation = pack ? calculatePackagePurchase({ count: quantity, factor: pack.factor, baseUnit: match.product.unit, packageUnitCost: unitCost, vatRate, discountAmount, priceIncludesVat: row.priceType === "included" }) : calculatePurchaseLine({ quantity, unitCost, vatRate, discountAmount, priceIncludesVat: row.priceType === "included" });
    return { line: { ...match.product, packageId: match.packageId, quantity, unitCost, vatRate, discountAmount, priceIncludesVat: row.priceType === "included" }, total: calculation.lineTotal.toFixed(2), netUnitCost: calculation.netAmount.div(baseQty).toFixed(2) } as const;
  } catch {
    return { error: "KDV, iskonto veya tutar geçersiz." } as const;
  }
}
