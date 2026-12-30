import Decimal from "decimal.js";
import { calculatePurchaseLine } from "@/lib/accounting/purchase-calculator";
import { invoiceDecimal, MAX_INVOICE_FILE, MAX_INVOICE_ROWS, type InvoiceRow } from "@/lib/purchase-import";

const INVOICE = "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2";
const BASIC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const AGG = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";

export type InvoiceDocument = { invoiceNumber: string; invoiceDate: string; supplierName: string; total: string; rows: InvoiceRow[] };
function fail(message: string): never { throw new Error(message); }
function children(el: Element, ns: string, name: string) {
  return Array.from(el.children).filter(child => child.namespaceURI === ns && child.localName === name);
}
function one(el: Element, ns: string, name: string, required = true): Element | undefined {
  const values = children(el, ns, name);
  if (values.length > 1 || (required && !values.length)) fail("XML fatura alanı eksik veya birden fazla: " + name);
  return values[0];
}
function basic(el: Element, name: string, required = true) {
  const value = one(el, BASIC, name, required)?.textContent?.trim() ?? "";
  if (required && !value) fail("XML fatura alanı boş: " + name);
  if (value.length > 200) fail("XML fatura alanı çok uzun: " + name);
  return value;
}
function amount(el: Element, name: string, required = true) {
  const node = one(el, BASIC, name, required);
  if (!node) return new Decimal(0);
  if (node.getAttribute("currencyID") !== "TRY") fail("Yalnız TRY cinsinden fatura tutarları desteklenir.");
  const text = node.textContent?.trim() ?? "";
  const result = invoiceDecimal(text, 2);
  if (result === null) fail("Geçersiz veya ikiden fazla ondalık basamaklı tutar: " + name);
  return new Decimal(result);
}
function equal(actual: Decimal, expected: Decimal, name: string) {
  if (!actual.eq(expected)) fail("XML toplamı hesapla uyuşmuyor: " + name);
}
function rejectChildren(el: Element, names: string[]) {
  if (names.some(name => children(el, AGG, name).length)) fail("Bu XML fatura yapısı otomatik aktarım için desteklenmiyor. Belgeyi elle girin.");
}

export function parseUblInvoice(source: string): InvoiceDocument {
  if (!source || source.length > MAX_INVOICE_FILE || /<!\s*(DOCTYPE|ENTITY)/i.test(source)) fail("XML boş, büyük veya desteklenmeyen DTD/ENTITY içeriyor.");
  const doc = new DOMParser().parseFromString(source, "application/xml");
  const root = doc.documentElement;
  if (root.namespaceURI !== INVOICE || root.localName !== "Invoice" || doc.getElementsByTagNameNS("*", "parsererror").length)
    fail("Geçerli UBL Invoice XML belgesi gerekli.");
  if (basic(root, "DocumentCurrencyCode") !== "TRY" || basic(root, "InvoiceTypeCode") !== "SATIS")
    fail("Bu sürüm sadece TRY cinsinden SATIS türü basit alış faturalarını destekler; iade ve özel vergi türleri elle girilmelidir.");
  rejectChildren(root, ["AllowanceCharge", "WithholdingTaxTotal", "PrepaidPayment", "TaxExchangeRate", "PricingExchangeRate", "PaymentExchangeRate"]);
  const invoiceNumber = basic(root,"ID");
  const invoiceDate = basic(root,"IssueDate");
  const date = new Date(invoiceDate + "T00:00:00Z");
  if (invoiceNumber.length > 100 || !/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== invoiceDate)
    fail("Belge numarası veya tarihi geçersiz.");
  const supplier = one(root,AGG,"AccountingSupplierParty")!;
  const party = one(supplier,AGG,"Party")!;
  const partyName = one(party,AGG,"PartyName",false);
  const supplierName = partyName ? basic(partyName,"Name") : "";
  const lines = children(root,AGG,"InvoiceLine");
  if (!lines.length || lines.length > MAX_INVOICE_ROWS) fail("XML belge 1–100 satır içermeli.");
  let net = new Decimal(0), vat = new Decimal(0), total = new Decimal(0);
  const rows = lines.map((line, i): InvoiceRow => {
    rejectChildren(line, ["WithholdingTaxTotal", "SubInvoiceLine", "Delivery"]);
    const quantityNode = one(line,BASIC,"InvoicedQuantity")!;
    const quantity = invoiceDecimal(quantityNode.textContent?.trim() ?? "", 3);
    const sourceUnit = quantityNode.getAttribute("unitCode") || "";
    if (!quantity || !sourceUnit || sourceUnit.length > 20 || new Decimal(quantity).lte(0)) fail("XML miktarı veya birimi geçersiz.");
    const price = one(line,AGG,"Price")!;
    rejectChildren(price, ["AllowanceCharge"]);
    const base = basic(price,"BaseQuantity",false);
    if (base && (!/^1(?:\.0+)?$/.test(base))) fail("Birim fiyatın baz miktarı bir değil; elle girin.");
    const unitCost = amount(price,"PriceAmount");
    if (unitCost.lte(0)) fail("Birim alış fiyatı sıfır veya geçersiz.");
    const item = one(line,AGG,"Item")!;
    const name = basic(item,"Name");
    let barcode = "";
    const standard = one(item,AGG,"StandardItemIdentification",false);
    const id = standard ? one(standard,BASIC,"ID",false) : undefined;
    if (id && /^(GTIN|EAN|EAN13|UPC)$/i.test(id.getAttribute("schemeID") || "") && /^\d{3,30}$/.test(id.textContent?.trim() || "")) barcode = id.textContent!.trim();
    let discount = new Decimal(0);
    for(const allowance of children(line,AGG,"AllowanceCharge")) {
      if (basic(allowance,"ChargeIndicator") !== "false") fail("Satır ek ücreti desteklenmiyor.");
      discount = discount.plus(amount(allowance,"Amount"));
    }
    const tax = one(line,AGG,"TaxTotal")!;
    const subtotal = one(tax,AGG,"TaxSubtotal")!;
    const category = one(subtotal,AGG,"TaxCategory")!;
    const scheme = one(category,AGG,"TaxScheme")!;
    if (basic(scheme,"TaxTypeCode") !== "0015") fail("Yalnız standart KDV satırları desteklenir.");
    const vatRate = invoiceDecimal(basic(subtotal,"Percent"),2);
    if (vatRate === null) fail("KDV oranı geçersiz.");
    const calculation = calculatePurchaseLine({ quantity, unitCost, vatRate, discountAmount: discount, priceIncludesVat: false });
    equal(amount(line,"LineExtensionAmount"), calculation.netAmount, "satır net tutarı");
    equal(amount(tax,"TaxAmount"), calculation.vatAmount, "satır KDV");
    equal(amount(subtotal,"TaxAmount"), calculation.vatAmount, "satır KDV alt toplamı");
    equal(amount(subtotal,"TaxableAmount"), calculation.netAmount, "KDV matrahı");
    net = net.plus(calculation.netAmount); vat = vat.plus(calculation.vatAmount); total = total.plus(calculation.lineTotal);
    return { sourceRow: i+1, name, barcode, quantity, unitCost: unitCost.toFixed(2), vatRate, priceType:"excluded", discountAmount:discount.toFixed(2), sourceUnit };
  });
  const monetary = one(root,AGG,"LegalMonetaryTotal")!;
  equal(amount(monetary,"LineExtensionAmount"),net,"belge satır toplamı");
  equal(amount(monetary,"TaxExclusiveAmount"),net,"belge net tutarı");
  equal(amount(monetary,"TaxInclusiveAmount"),total,"belge KDV dahil tutarı");
  equal(amount(monetary,"PayableAmount"),total,"ödenecek tutar");
  for (const field of ["ChargeTotalAmount","PrepaidAmount","PayableRoundingAmount"]) equal(amount(monetary,field,false),new Decimal(0),field);
  const headerTax = one(root,AGG,"TaxTotal");
  equal(amount(headerTax!,"TaxAmount"),vat,"belge KDV toplamı");
  if (total.gt("9999999999.99")) fail("Belge tutarı sistem sınırını aşıyor.");
  return { invoiceNumber, invoiceDate, supplierName, total: total.toFixed(2), rows };
}
