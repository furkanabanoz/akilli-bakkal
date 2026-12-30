import { test, expect } from "@playwright/test";
import { build } from "esbuild";

test("UBL invoice preview validates document totals and rejects unsupported XML", async ({ page }) => {
  const bundle = await build({ stdin: { contents: "import {parseUblInvoice} from './src/lib/purchase-ubl-import'; window.parseUblInvoice = parseUblInvoice;", resolveDir: process.cwd(), sourcefile: "ubl-entry.ts" }, bundle: true, write: false, platform: "browser", format: "iife" });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const XML = `<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:c="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:a="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">
  <c:ID>TEST2026000000001</c:ID><c:IssueDate>2026-12-30</c:IssueDate><c:InvoiceTypeCode>SATIS</c:InvoiceTypeCode><c:DocumentCurrencyCode>TRY</c:DocumentCurrencyCode>
  <a:AccountingSupplierParty><a:Party><a:PartyName><c:Name>Sentetik Tedarikçi</c:Name></a:PartyName></a:Party></a:AccountingSupplierParty>
  <a:TaxTotal><c:TaxAmount currencyID="TRY">2.40</c:TaxAmount></a:TaxTotal>
  <a:LegalMonetaryTotal><c:LineExtensionAmount currencyID="TRY">24.00</c:LineExtensionAmount><c:TaxExclusiveAmount currencyID="TRY">24.00</c:TaxExclusiveAmount><c:TaxInclusiveAmount currencyID="TRY">26.40</c:TaxInclusiveAmount><c:PayableAmount currencyID="TRY">26.40</c:PayableAmount></a:LegalMonetaryTotal>
  <a:InvoiceLine><c:InvoicedQuantity unitCode="C62">2</c:InvoicedQuantity><c:LineExtensionAmount currencyID="TRY">24.00</c:LineExtensionAmount>
  <a:AllowanceCharge><c:ChargeIndicator>false</c:ChargeIndicator><c:Amount currencyID="TRY">1.00</c:Amount></a:AllowanceCharge>
  <a:TaxTotal><c:TaxAmount currencyID="TRY">2.40</c:TaxAmount><a:TaxSubtotal><c:TaxableAmount currencyID="TRY">24.00</c:TaxableAmount><c:TaxAmount currencyID="TRY">2.40</c:TaxAmount><c:Percent>10</c:Percent><a:TaxCategory><a:TaxScheme><c:TaxTypeCode>0015</c:TaxTypeCode></a:TaxScheme></a:TaxCategory></a:TaxSubtotal></a:TaxTotal>
  <a:Item><c:Name>Örnek süt</c:Name><a:StandardItemIdentification><c:ID schemeID="GTIN">00123456</c:ID></a:StandardItemIdentification></a:Item>
  <a:Price><c:PriceAmount currencyID="TRY">12.50</c:PriceAmount></a:Price>
  </a:InvoiceLine></Invoice>`;
  const parse = (xml: string) => page.evaluate(s => {
    try {
      const parser = (window as unknown as { parseUblInvoice: (value: string) => { total: string; invoiceNumber: string; rows: { barcode: string; sourceUnit: string }[] } }).parseUblInvoice;
      return { data: parser(s) };
    } catch (e) { return { error: e instanceof Error ? e.message : "parse error" }; }
  }, xml);
  const good = await parse(XML);
  expect(good.data?.total).toBe("26.40");
  expect(good.data?.rows[0].barcode).toBe("00123456");
  expect(good.data?.rows[0].sourceUnit).toBe("C62");
  expect(good.data?.invoiceNumber).toBe("TEST2026000000001");
  for (const xml of [XML.replace(">SATIS<",">IADE<"), XML.replace(">TRY<",">EUR<"), XML.replace('>26.40</c:PayableAmount>','>20.40</c:PayableAmount>'), XML.replace(">0015<",">9999<"), '<!DOCTYPE Invoice [<!ENTITY x "x">]>' + XML]) {
    expect((await parse(xml)).error).toBeTruthy();
  }
});
