"use client";

import { useState } from "react";
import Decimal from "decimal.js";
import { parseUblInvoice, type InvoiceDocument } from "@/lib/purchase-ubl-import";
import {
  MAX_INVOICE_FILE, MAX_INVOICE_ROWS, parseInvoiceTable, parseInvoiceText,
  validateInvoiceRow, type InvoiceMatch, type InvoiceRow, type InvoiceProduct,
} from "@/lib/purchase-import";

type DraftLine = NonNullable<ReturnType<typeof validateInvoiceRow>["line"]>;
type Row = InvoiceRow & { match: InvoiceMatch | null; skipped: boolean; original: string };
const fieldClass = "w-full min-w-0 rounded-md border border-border bg-background px-2 py-2 text-sm";
const buttonClass = "min-h-10 rounded-lg border border-border px-3 py-2 text-sm font-medium disabled:opacity-50";
const money = (s: string | number) => Number(s).toLocaleString("tr-TR", { style: "currency", currency: "TRY" });

export default function InvoiceImport({ existingIds, onApply, disabled = false }: {
  existingIds: string[];
  onApply: (lines: DraftLine[], document?: Omit<InvoiceDocument, "rows">) => boolean;
  disabled?: boolean;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [invoiceDoc, setDocument] = useState<Omit<InvoiceDocument, "rows"> | null>(null);
  const [unitChecked, setUnitChecked] = useState(false);
  const [manual, setManual] = useState<{ row: number; query: string; results: InvoiceProduct[]; searched: boolean } | null>(null);


  async function matchRows(input: Row[]) {
    const active = input.filter(row => !row.skipped && !row.match);
    if (!active.length) return;
    setUnitChecked(false);
    const response = await fetch("/api/purchases/products/search", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(active.map(({ name, barcode }) => ({ name: name.trim(), barcode: barcode.trim() }))),
    });
    if (!response.ok) throw new Error(response.status === 429 ? "Çok fazla arama yapıldı. Bir dakika sonra tekrar deneyin." : "Ürün eşleştirmesi yapılamadı.");
    const data = await response.json() as { matches: (InvoiceMatch | null)[] };
    if (!Array.isArray(data.matches) || data.matches.length !== active.length) throw new Error("Eşleştirme sonucu eksik.");
    let i = 0;
    setRows(input.map(row => row.skipped || row.match ? row : { ...row, match: data.matches[i++] }));
  }

  async function prepare(table: unknown[][], source: string) {
    const next = parseInvoiceTable(table).map(row => ({
      ...row, match: null, skipped: false, original: row.name || row.barcode,
    }));
    setRows(next);
    setSourceName(source);
    await matchRows(next);
  }

  async function load(file: File) {
    setBusy(true); setError(""); setMessage(""); setRows([]); setSourceName(""); setManual(null); setDocument(null); setUnitChecked(false);
    try {
      if (!file.size || file.size > MAX_INVOICE_FILE) throw new Error("Dosya boş veya 2 MB sınırını aşıyor.");
      if (/\.xlsx$/i.test(file.name)) {
        const { readSheet } = await import("read-excel-file/browser");
        await prepare(await readSheet(file), file.name);
      } else if (/\.xml$/i.test(file.name)) {
        const { rows: parsed, ...metadata } = parseUblInvoice(await file.text());
        const next = parsed.map(row => ({ ...row, original: row.name || row.barcode, match: null, skipped: false }));
        setDocument(metadata); setRows(next); setSourceName(file.name);
        await matchRows(next);
      } else if (/\.(csv|tsv|txt)$/i.test(file.name)) {
        const buffer = await file.arrayBuffer();
        let content: string;
        try { content = new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
        catch { content = new TextDecoder("windows-1254").decode(buffer); }
        await prepare(parseInvoiceText(content), file.name);
      } else throw new Error("CSV, TSV, TXT, XLSX veya XML dosyası seçin.");
    } catch (e) { setError(e instanceof Error ? e.message : "Dosya okunamadı."); }
    finally { setBusy(false); }
  }

  async function loadPaste() {
    setBusy(true); setError(""); setMessage(""); setRows([]); setSourceName(""); setManual(null); setDocument(null); setUnitChecked(false);
    try { await prepare(parseInvoiceText(paste), "Yapıştırılan liste"); }
    catch (e) { setError(e instanceof Error ? e.message : "Liste okunamadı."); }
    finally { setBusy(false); }
  }

  function edit(index: number, patch: Partial<Row>) {
    setRows(current => current.map((row, i) => i === index ? { ...row, ...patch } : row));
    setMessage("");
    setUnitChecked(false);
  }

  const selected = rows.filter(row => !row.skipped);
  const counts = new Map<string, number>();
  for (const row of selected) if (row.match) counts.set(row.match.product.id, (counts.get(row.match.product.id) ?? 0) + 1);
  const evaluate = (row: Row) => {
    if (row.match && (existingIds.includes(row.match.product.id) || (counts.get(row.match.product.id) ?? 0) > 1))
      return { error: "Bu ürün faturada birden fazla kez var. Kalemleri kontrol edin; birleştirme otomatik yapılmaz." } as const;
    return validateInvoiceRow(row, row.match);
  };
  const evaluated = selected.map(evaluate);
  const valid = evaluated.flatMap(r => "line" in r && r.line ? [{ line: r.line, total: r.total }] : []);
  const total = valid.reduce((sum, r) => sum.plus(r.total), new Decimal(0));
  const canApply = !busy && !disabled && selected.length > 0 && valid.length === selected.length &&
    existingIds.length + selected.length <= MAX_INVOICE_ROWS && total.lte("9999999999.99") &&
    (!invoiceDoc || (unitChecked && existingIds.length === 0 && selected.length === rows.length && total.eq(invoiceDoc.total)));

  function downloadTemplate() {
    const blob = new Blob(["\uFEFFÜrün adı;Barkod;Miktar;Birim alış fiyatı;KDV;Fiyat türü;İskonto\r\nÖrnek ürün;;2;12,50;10;KDV hariç;0\r\n"], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "alis-faturasi-sablonu.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <details className="rounded-2xl border border-border bg-card p-4" onKeyDown={event => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type !== "checkbox" && event.target.type !== "file") event.preventDefault();
  }}>
    <summary className="cursor-pointer font-semibold">Dosyadan fatura kalemlerini aktar</summary>
    <p className="mt-2 text-sm text-muted-foreground">Excel, CSV, desteklenen basit UBL XML veya yapıştırılmış tablodan en fazla 100 kalemi mevcut ürünlerle eşleştirin. Bu işlem stok veya cari hareket oluşturmaz; yalnızca aşağıdaki alış faturası taslağını doldurur.</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <label className="min-w-0 flex-1 text-sm font-medium">Dosya seç (CSV / XLSX / TSV / TXT / XML)
        <input type="file" accept=".csv,.xlsx,.tsv,.txt,.xml" disabled={busy || disabled} className={fieldClass} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void load(file); }} />
      </label>
      <button type="button" className={buttonClass + " self-end"} onClick={downloadTemplate}>Örnek CSV indir</button>
    </div>
    <label className="mt-3 block text-sm font-medium">Excel veya CSV tablosunu yapıştır
      <textarea rows={3} className={fieldClass} value={paste} disabled={busy || disabled} onChange={event => setPaste(event.target.value)} placeholder="Ürün adı;Barkod;Miktar;Birim alış fiyatı;KDV;Fiyat türü" />
    </label>
    <button type="button" className={buttonClass + " mt-2"} disabled={busy || disabled || !paste.trim()} onClick={() => void loadPaste()}>Listeyi incele</button>
    {busy && <p role="status" className="mt-2 text-sm">Dosya okunuyor ve katalog eşleştiriliyor…</p>}
    {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    {message && <p role="status" className="mt-2 text-sm text-emerald-700">{message}</p>}
    {rows.length > 0 && <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="font-semibold">{sourceName}</p><p className="text-sm text-muted-foreground">{valid.length}/{selected.length} hazır · {rows.length - selected.length} atlanan · Hazır kalemler: {money(total.toFixed(2))}</p></div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} disabled={busy || disabled} onClick={() => {
            setBusy(true); setError(""); void matchRows(rows).catch(e => setError(e instanceof Error ? e.message : "Eşleştirme başarısız.")).finally(() => setBusy(false));
          }}>Eşleşmeyenleri yeniden ara</button>
          <button type="button" className={buttonClass} disabled={busy || disabled} onClick={() => { setRows([]); setSourceName(""); setManual(null); setDocument(null); setUnitChecked(false); }}>Aktarımı iptal et</button>
        </div>
      </div>
      {invoiceDoc && <div className="space-y-1 rounded-lg border border-border bg-muted/40 p-3 text-sm">
        <p className="font-semibold">XML fatura bilgileri</p>
        <p>{invoiceDoc.invoiceNumber} · {invoiceDoc.invoiceDate} · {invoiceDoc.supplierName || "Tedarikçi adı belirtilmemiş"}</p>
        <p>Belge toplamı: <strong>{money(invoiceDoc.total)}</strong> · Hazır kalemler: {money(total.toFixed(2))}</p>
        <p className="text-xs text-muted-foreground">XML tamamı boş bir fatura taslağına aktarılır. Tüm kalemler ve toplam eşleşmeli. Belge birimleri katalogdaki temel/koli birimiyle karşılaştırılmalıdır; otomatik birim dönüşümü yapılmaz.</p>
        <label className="flex items-start gap-2"><input type="checkbox" checked={unitChecked} disabled={busy || disabled} onChange={event => setUnitChecked(event.target.checked)} /> Tüm belge miktarlarını ve birimlerini kontrol ettim.</label>
      </div>}
      <fieldset disabled={busy || disabled} className="space-y-2">
        <label className="block text-sm">Boş fiyat türlerini topluca tamamla
          <select className={fieldClass} value="" disabled={Boolean(invoiceDoc)} onChange={event => { const priceType = event.target.value as InvoiceRow["priceType"]; if (priceType) setRows(current => current.map(row => row.priceType ? row : { ...row, priceType })); }}>
            <option value="">Faturadan kontrol edip seçin</option><option value="excluded">KDV hariç</option><option value="included">KDV dahil</option>
          </select>
        </label>
        <p className="text-xs text-muted-foreground">Barkod varsa tam barkod kullanılır; yoksa tam ürün adı aranır. Eşleşme bulunamıyorsa kayıtlı ürün adını veya barkodu düzeltin ve yeniden eşleştirin. Koli barkodu tanınırsa koli birimi kullanılır. Birim ve KDV bilgilerini faturayla karşılaştırın.</p>
        <div className="max-h-[36rem] space-y-2 overflow-y-auto pr-1">
          {rows.map((row, i) => {
            const result = evaluate(row);
            return <div key={row.sourceRow} className="rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">Satır {row.sourceRow} · {row.original || "İsimsiz ürün"}{row.sourceUnit ? " · Belge birimi: " + row.sourceUnit : ""}</p>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.skipped} disabled={Boolean(invoiceDoc)} onChange={e => edit(i, { skipped: e.target.checked })} /> Bu satırı atla</label>
              </div>
              {!row.skipped && <>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className="text-xs">Eşleştirilecek ürün adı<input className={fieldClass} maxLength={200} value={row.name} onChange={e => edit(i, { name: e.target.value, match: null })}/></label>
                  <label className="text-xs">Barkod<input className={fieldClass} maxLength={100} value={row.barcode} onChange={e => edit(i, { barcode: e.target.value, match: null })}/></label>
                </div>
                {row.match && <p className="mt-2 text-sm text-emerald-700">Eşleşti: {row.match.product.name} · {row.match.product.packages.find(p => p.id === row.match?.packageId)?.name ?? row.match.product.unit}</p>}
                {!row.match && <button type="button" className={buttonClass + " mt-2"} onClick={() => setManual({ row: row.sourceRow, query: row.name || row.barcode, results: [], searched: false })}>Katalogdan elle seç</button>}
                {manual?.row === row.sourceRow && <div className="mt-2 rounded-lg border border-border p-2 space-y-2">
                  <label className="block text-xs">Katalogda ara<input className={fieldClass} value={manual.query} onChange={event => setManual({ ...manual, query: event.target.value, results: [], searched: false })}/></label>
                  <button type="button" className={buttonClass} disabled={busy || manual.query.trim().length < 2 || manual.query.trim().length > 100} onClick={async () => {
                    setBusy(true); setError("");
                    try {
                      const response = await fetch(`/api/purchases/products/search?q=${encodeURIComponent(manual.query.trim())}`);
                      if (!response.ok) throw new Error("Katalog araması yapılamadı.");
                      const data = await response.json() as { products: InvoiceProduct[] };
                      setManual({ ...manual, results: data.products, searched: true });
                    } catch (e) { setError(e instanceof Error ? e.message : "Arama başarısız."); }
                    finally { setBusy(false); }
                  }}>Ara</button>
                  <button type="button" className={buttonClass + " ml-2"} onClick={() => setManual(null)}>Vazgeç</button>
                  {manual.searched && !manual.results.length && <p className="text-sm text-muted-foreground">Ürün bulunamadı. Ürünü önce kataloğa ekleyin veya bu satırı atlayın.</p>}
                  {manual.results.map(product => <button key={product.id} type="button" className="block w-full rounded-md border border-border p-2 text-left text-sm hover:bg-muted" onClick={() => {
                    // An explicit choice replaces the import lookup keys; the source label stays visible.
                    edit(i, { name: product.name, barcode: "", match: { product } });
                    setManual(null);
                  }}>{product.name} · {product.unit} · {money(product.purchasePrice)}</button>)}
                </div>}
                {row.match && !row.barcode && row.match.product.packages.length > 0 && <label className="mt-2 block text-xs">Alış birimi (belgeden kontrol edin)
                  <select className={fieldClass} value={row.match.packageId ?? ""} onChange={event => edit(i, { match: { product: row.match!.product, packageId: event.target.value || undefined } })}>
                    <option value="">{row.match.product.unit}</option>
                    {row.match.product.packages.map(pack => <option key={pack.id} value={pack.id}>{pack.name} · {pack.factor} {row.match!.product.unit}</option>)}
                  </select>
                </label>}

                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {([["quantity","Miktar"],["unitCost","Birim alış fiyatı"],["vatRate","KDV %"],["discountAmount","İskonto TL"]] as const).map(([field,label]) => <label key={field} className="text-xs">{label}<input className={fieldClass} inputMode="decimal" maxLength={20} readOnly={Boolean(invoiceDoc)} value={row[field]} onChange={e => edit(i, { [field]: e.target.value })}/></label>)}
                  <label className="text-xs">Fiyat türü<select className={fieldClass} value={row.priceType} disabled={Boolean(invoiceDoc)} onChange={e => edit(i, { priceType: e.target.value as InvoiceRow["priceType"] })}><option value="">Seçin</option><option value="excluded">KDV hariç</option><option value="included">KDV dahil</option></select></label>
                </div>
                {"error" in result ? <p className="mt-2 text-sm text-red-600">{result.error}</p> : <p className="mt-2 text-sm">Toplam: <strong>{money(result.total!)}</strong> · Net birim maliyet: {money(result.netUnitCost!)} (mevcut {money(row.match!.product.purchasePrice)})</p>}
              </>}
            </div>;
          })}
        </div>
      </fieldset>
      {existingIds.length + selected.length > MAX_INVOICE_ROWS && <p role="alert" className="text-sm text-red-600">Mevcut kalemlerle birlikte en fazla 100 ürün eklenebilir.</p>}
      <button type="button" className="min-h-11 w-full rounded-lg bg-emerald-700 px-3 font-semibold text-white disabled:opacity-50" disabled={!canApply} onClick={() => {
        if (!canApply) return;
        if (!onApply(valid.map(r => r.line), invoiceDoc ?? undefined)) { setError("Mevcut fatura bilgileriyle çakışma var. Belge numarasını ve tedarikçiyi kontrol edin."); return; }
        setRows([]); setSourceName(""); setManual(null); setDocument(null); setUnitChecked(false); setPaste(""); setMessage(`${valid.length} kalem fatura taslağına eklendi. Tedarikçi, tarih ve ödeme bilgilerini kontrol edip faturayı ayrıca kaydedin.`);
      }}> {selected.length} kalemi fatura taslağına ekle</button>
    </div>}
  </details>;
}
