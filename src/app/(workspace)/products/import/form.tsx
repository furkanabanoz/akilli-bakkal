"use client";

import { useState } from "react";
import Papa from "papaparse";
import { importProducts } from "./actions";

const MAX_IMPORT_ROWS = 20000;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const IMPORT_BATCH_SIZE = 100;

function splitIntoBatches<T>(rows: T[]): T[][] {
  const batches: T[][] = [];

  for (let i = 0; i < rows.length; i += IMPORT_BATCH_SIZE) {
    batches.push(rows.slice(i, i + IMPORT_BATCH_SIZE));
  }

  return batches;
}

function findDuplicateBarcodes(rows: string[][]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const row of rows) {
    const barcode = row[0]?.trim();

    if (!barcode) continue;

    if (seen.has(barcode)) duplicates.add(barcode);
    seen.add(barcode);
  }

  return [...duplicates];
}

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]/g, "");
}

const HEADER_ALIASES = [
  ["barkod", "barkodno", "barkodnumarasi", "barcode", "barcodes", "ean", "ean13", "gtin", "upc"],
  ["urunadi", "urunismi", "urun", "name", "product", "productname", "title", "maladi"],
  ["satisfiyati", "satisfiyat", "fiyat", "price", "saleprice", "sellingprice", "retailprice"],
  ["kdv", "kdvorani", "kdvyuzdesi", "vat", "vatrate", "tax", "taxrate"],
];

function detectMapping(headers: string[]): number[] {
  const normalized = headers.map(normalizeHeader);

  return HEADER_ALIASES.map(aliases => {
    const matches = normalized
      .map((header, index) => aliases.includes(header) ? index : -1)
      .filter(index => index >= 0);

    return matches.length === 1 ? matches[0] : -1;
  });
}

const fields = ["Barkod", "Ürün adı", "Satış fiyatı", "KDV %"];
const template = [fields, ["2000000000015", "Örnek ürün", "12,50", "10"]];

function parseDelimitedText(content: string): string[][] {
  const csv = Papa.parse<string[]>(content.replace(/^\uFEFF/, ""), {
    skipEmptyLines: "greedy",
    dynamicTyping: false,
    delimitersToGuess: [";", ",", "\t", "|"],
  });

  const error = csv.errors.find(
    item => item.code !== "UndetectableDelimiter"
  );

  if (error) {
    throw new Error(
      `Satır ${Number(error.row ?? 0) + 1}: ${error.message}`
    );
  }

  return csv.data.map(row =>
    row.map(cell => String(cell ?? "").trim())
  );
}

function parseJsonProducts(content: string): string[][] {
  const parsed: unknown = JSON.parse(content.replace(/^\uFEFF/, ""));

  const items = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && "products" in parsed
      ? parsed.products
      : null;

  if (!Array.isArray(items) || !items.length) {
    throw new Error("JSON bir ürün dizisi içermelidir.");
  }

  if (items.length > MAX_IMPORT_ROWS) {
    throw new Error("JSON aktarım sınırı 20.000 üründür.");
  }

  const rows = items.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`${index + 1}. JSON ürünü geçersiz.`);
    }

    const entries = Object.entries(item);
    const headers = entries.map(([key]) => key);
    const mapping = detectMapping(headers);

    return mapping.map((column, field) => {
      if (column < 0) {
        if (field < 2) {
          throw new Error(`${index + 1}. üründe barkod veya ürün adı eksik ya da belirsiz.`);
        }
        return "";
      }

      const value: unknown = entries[column][1];

      if (value === null || value === undefined) return "";

      if (field === 0 && typeof value !== "string") {
        throw new Error(`${index + 1}. ürünün barkodu JSON içinde metin olmalıdır.`);
      }

      if (typeof value !== "string" && typeof value !== "number") {
        throw new Error(`${index + 1}. üründe geçersiz alan değeri.`);
      }

      return String(value).trim();
    });
  });

  return [fields, ...rows];
}

function parseImportText(content: string): string[][] {
  const clean = content.replace(/^\uFEFF/, "");

  if (!clean.trim()) throw new Error("Aktarılacak veri bulunamadı.");

  if (new Blob([clean]).size > MAX_FILE_BYTES) {
    throw new Error("Veri boyutu 20 MB sınırını aşıyor.");
  }

  return clean.trimStart().startsWith("[") || clean.trimStart().startsWith("{")
    ? parseJsonProducts(clean)
    : parseDelimitedText(clean);
}

export default function ImportForm({ categories }: {
  categories: { id: string; name: string }[];
}) {
  const [categoryId, setCategoryId] = useState("");
  const [onlyNew, setOnlyNew] = useState(true);
  const [allowIncomplete, setAllowIncomplete] = useState(false);
  const [table, setTable] = useState<string[][]>([]);
  const [mapping, setMapping] = useState([0,1,2,3]);
  const [result, setResult] = useState<Awaited<ReturnType<typeof importProducts>>>();
  const [busy, setBusy] = useState(false);
  const [batchTokens, setBatchTokens] = useState<string[]>([]);
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const [pastedText, setPastedText] = useState("");

  function resetImport() {
    setTable([]);
    setResult(undefined);
    setBatchTokens([]);
    setProgress("");
    setMessage("");
  }

  function prepareTable(data: string[][]) {
    if (data.length < 2) {
      throw new Error("Aktarılabilecek ürün bulunamadı.");
    }

    if (data.length > MAX_IMPORT_ROWS + 1) {
      throw new Error("Aktarım sınırı 20.000 üründür.");
    }

    const width = data[0].length;

    if (width < 2 || width > 50) {
      throw new Error("En az 2, en fazla 50 sütun kullanılabilir.");
    }

    if (data.some(row => row.length !== width)) {
      throw new Error("Sütun sayısı uyuşmayan satırlar var.");
    }

    const nextMapping = detectMapping(data[0]);

    const incomplete =
      nextMapping.slice(2).includes(-1) ||
      data.slice(1).some(row =>
        nextMapping.slice(2).some(column =>
          column >= 0 && !row[column]?.trim()
        )
      );

    setTable(data);
    setMapping(nextMapping);
    setAllowIncomplete(incomplete);

    if (incomplete) setOnlyNew(true);
  }

  async function load(file: File) {
    setBusy(true);
    resetImport();

    try {
      if (file.size > MAX_FILE_BYTES) {
        throw new Error("Dosya boyutu 20 MB sınırını aşıyor.");
      }

      let data: string[][];

      if (/\.xlsx$/i.test(file.name)) {
        const { readSheet } = await import("read-excel-file/browser");
        const sheet = await readSheet(file);

        if (sheet.length > 0) {
          const headers = sheet[0].map(cell => String(cell ?? ""));
          const barcodeColumn = detectMapping(headers)[0];

          if (barcodeColumn < 0 && sheet.slice(1).some(
            row => row.some(cell => typeof cell === "number")
          )) {
            throw new Error(
              "Barkod sütunu tanınamadı. Barkod başlığını ve metin biçimini kontrol edin."
            );
          }

          if (barcodeColumn >= 0 && sheet.slice(1).some(
            row => typeof row[barcodeColumn] === "number"
          )) {
            throw new Error(
              "Excel barkodları metin biçiminde olmalıdır. Sayısal barkodlar veri kaybına neden olabilir."
            );
          }
        }

        data = sheet.map(row =>
          row.map(cell => String(cell ?? "").trim())
        );
      } else {
        const buffer = await file.arrayBuffer();
        let content: string;

        try {
          content = new TextDecoder("utf-8", {
            fatal: true,
          }).decode(buffer);
        } catch {
          content = new TextDecoder("windows-1254").decode(buffer);
        }

        data = /\.json$/i.test(file.name)
          ? parseJsonProducts(content)
          : parseImportText(content);
      }

      prepareTable(data);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Dosya okunamadı."
      );
    } finally {
      setBusy(false);
    }
  }

  function loadPastedText() {
    resetImport();

    try {
      prepareTable(parseImportText(pastedText));
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Metin okunamadı."
      );
    }
  }

  async function submit(confirm = false) {
    setBusy(true);
    setMessage("");
    setProgress("");

    let completed = 0;
    let attempted = 0;

    try {
      const rows = table.slice(1).map(
        row => mapping.map(i => i < 0 ? "" : (row[i] ?? "").trim())
      );

      const duplicates = findDuplicateBarcodes(rows);

      if (duplicates.length) {
        setResult(undefined);
        throw new Error(
          `Mükerrer barkodlar: ${duplicates.slice(0, 20).join(", ")}`
        );
      }

      const batches = splitIntoBatches(rows);
      const options = { categoryId, onlyNew, allowIncomplete };

      if (allowIncomplete && !onlyNew) {
        throw new Error("Eksik bilgilerle yalnızca yeni ürün eklenebilir.");
      }

      if (batches.length > 1 && !onlyNew) {
        throw new Error("Büyük dosyalarda yalnızca yeni ürün ekleme desteklenir.");
      }

      if (confirm && batchTokens.length !== batches.length) {
        throw new Error("Önizlemeyi yeniden oluşturun.");
      }

      if (confirm && batches.length > 1 && !onlyNew) {
        throw new Error(
          "Büyük dosyalarda yalnızca yeni ürün ekleme desteklenir."
        );
      }

      const previews: Awaited<
        ReturnType<typeof importProducts>
      >["preview"] = [];

      const tokens: string[] = [];

      for (let i = 0; i < batches.length; i++) {
        attempted = i + 1;

        setProgress(
          `${confirm ? "Kaydediliyor" : "İnceleniyor"}: ${i + 1}/${batches.length} grup`
        );

        const next = await importProducts(
          batches[i],
          confirm ? batchTokens[i] : undefined,
          options
        );

        if (confirm && !next.saved) {
          throw new Error(
            `${i + 1}. grubun verileri değişti. Yeniden önizleme gerekli.`
          );
        }

        previews.push(...next.preview);
        tokens.push(next.token);

        if (confirm) completed += batches[i].length;
      }

      setBatchTokens(confirm ? [] : tokens);

      setResult({
        preview: previews,
        token: "",
        saved: confirm,
      });

      setProgress(
        confirm
          ? "Aktarım tamamlandı."
          : "Dosyanın tamamı incelendi."
      );
    } catch (error) {
      setResult(undefined);
      setBatchTokens([]);

      const detail = error instanceof Error
        ? error.message
        : "Aktarım başarısız.";

      setMessage(
        confirm
          ? `${detail} Tamamlandığı doğrulanan satır: ${completed}. Son denenen grup: ${attempted}. Tekrar denemeden önce ürün listesini kontrol edin.`
          : detail
      );
    } finally {
      setBusy(false);
    }
  }

  const invalid = result?.preview.filter(p => p.error && !p.skipped).length ?? 0;
  const previewRows = result?.preview ?? [];
  const skippedCount = previewRows.filter(p => p.skipped).length;
  const validRows = previewRows.filter(p => !p.error && !p.skipped);
  const newCount = validRows.filter(p => !p.previous).length;
  const updateCount = validRows.filter(p => !!p.previous).length;
  const inactiveCount = validRows.filter(p => p.incomplete).length;

  function downloadErrorReport() {
    const errors = previewRows.flatMap((row, index) =>
      row.error && !row.skipped
        ? [{
            "Satır": index + 2,
            "Barkod": row.barcode,
            "Ürün adı": row.name,
            "Satış fiyatı": row.salePrice,
            "KDV": row.vatRate,
            "Hata": row.error,
          }]
        : []
    );

    if (!errors.length) return;

    const csv = Papa.unparse(errors, {
      delimiter: ";",
      escapeFormulae: true,
    });

    const blob = new Blob(
      ["\uFEFF", csv],
      { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "urun-aktarim-hatalari.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <fieldset disabled={busy} aria-busy={busy} className="min-w-0 space-y-4 rounded-xl border bg-card p-4 text-sm [&_button]:rounded [&_button]:border [&_button]:p-2 [&_button:disabled]:opacity-50">
    <div className="flex flex-wrap items-center gap-4"><span className="w-full font-semibold">1. Şablon indirin veya kendi dosyanızı hazırlayın</span>
      <a className="underline" download="urun.csv" href={"data:text/csv;charset=utf-8," + encodeURIComponent("\uFEFF" + Papa.unparse(template,{ delimiter:";" }))}>CSV şablonu</a>
      <button onClick={async () => {
        const { default: write } = await import("write-excel-file/browser");
        await write(template.map(row => row.map(value => ({ value, type: String })))).toFile("urun.xlsx");
      }}>Excel şablonu</button>
      <label className="grid w-full min-w-0 gap-2 rounded-lg border border-dashed bg-muted/40 p-4 font-medium">2. Doldurulan dosyayı seçin<input className="w-full" type="file" aria-label="Ürün dosyası" accept=".csv,.xlsx,.json" onChange={event => {
        const file = event.target.files?.[0];
        if (file) void load(file);
        event.target.value = "";
      }} /></label>
    </div>
    <section className="space-y-3 rounded-xl border p-4">
      <h2 className="font-semibold">Kopyala ve yapıştır</h2>

      <p className="text-xs text-muted-foreground">
        Excel tablosunu, CSV metnini veya JSON ürün listesini
        başlıklarıyla birlikte buraya yapıştırın.
      </p>

      <textarea
        aria-label="Yapıştırılan ürün listesi"
        className="min-h-40 w-full rounded-lg border bg-background p-3 font-mono text-sm"
        value={pastedText}
        onChange={event => {
          setPastedText(event.target.value);
          resetImport();
        }}
        placeholder={"Barkod;Ürün adı\n2000000000015;Örnek ürün"}
      />

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!pastedText.trim()}
          onClick={loadPastedText}
        >
          Yapıştırılan veriyi hazırla
        </button>

        <button
          type="button"
          onClick={() => {
            setPastedText("");
            resetImport();
          }}
        >
          Temizle
        </button>

        <a
          className="underline"
          download="urunler.json"
          href={"data:application/json;charset=utf-8," +
            encodeURIComponent(JSON.stringify([
              {
                barcode: "2000000000015",
                name: "Örnek ürün",
                salePrice: "12.50",
                vatRate: "10",
              },
            ], null, 2))}
        >
          JSON şablonu
        </a>
      </div>
    </section>

    <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
      <label className="grid gap-2">
        Yeni ürünlerin kategorisi
        <select className="rounded border bg-background p-2"
          value={categoryId}
          onChange={e => {
            setCategoryId(e.target.value);
            setResult(undefined);
          }}>
          <option value="">Kategori seçilmedi</option>
          {categories.map(c =>
            <option key={c.id} value={c.id}>{c.name}</option>
          )}
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={onlyNew} disabled={allowIncomplete}
          onChange={e => {
            setOnlyNew(e.target.checked);
            setResult(undefined);
          }} />
        Yalnızca yeni ürünleri ekle
      </label>

      <label className="flex items-start gap-2 sm:col-span-2">
        <input
          type="checkbox"
          checked={allowIncomplete}
          onChange={e => {
            setAllowIncomplete(e.target.checked);
            if (e.target.checked) setOnlyNew(true);
            setResult(undefined);
            setBatchTokens([]);
            setProgress("");
          }}
        />
        <span>
          <strong>Fiyat veya KDV olmadan ürün ekle</strong>
          <span className="block text-xs text-muted-foreground">
            Eksik bilgili ürünler pasif kaydedilir.
            Bilgileri tamamlanana kadar satılamaz.
          </span>
        </span>
      </label>
    </div>
    {message && <p role="alert">{message}</p>}
    {progress && <p role="status">{progress}</p>}
    {table.length > 0 && !result?.saved && <div className="flex flex-wrap gap-3">
      {fields.map((field,i) => <label key={field}>{field} <select className="border p-1" value={mapping[i]}
        onChange={e => { setResult(undefined); setMapping(mapping.map((v,j) => i === j ? Number(e.target.value) : v)); }}>
        <option value={-1}>
          {i < 2 ? "Sütun seçin" : "Belirtilmedi"}
        </option>
        {table[0].map((header,j) => <option key={j} value={j}>{j+1}. {header}</option>)}
      </select></label>)}
      <button disabled={
        mapping[0] < 0 ||
        mapping[1] < 0 ||
        (!allowIncomplete && mapping.some(i => i < 0)) ||
        new Set(mapping.filter(i => i >= 0)).size !==
          mapping.filter(i => i >= 0).length
      } onClick={() => submit()}>Önizle</button>
    </div>}
    {result && <>
      <section className="space-y-4 rounded-xl border p-4">
        <h2 className="font-semibold">
          {result.saved ? "Aktarım sonucu" : "Aktarım özeti"}
        </h2>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            ["Toplam ürün", previewRows.length],
            ["Yeni ürün", newCount],
            ["Güncellenecek", updateCount],
            ["Pasif ürün", inactiveCount],
            ["Atlanan", skippedCount],
            ["Hatalı", invalid],
          ].map(([label, count]) => (
            <div key={label} className="rounded-lg border bg-background p-3">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{count}</p>
            </div>
          ))}
        </div>

        {invalid > 0 && (
          <div className="space-y-3 rounded-lg border border-red-300 bg-red-50 p-3 text-red-900">
            <p>
              {invalid} hatalı satır bulundu.
              Kayıt yapmadan önce hataları düzeltin.
            </p>
            <button type="button" onClick={downloadErrorReport}>
              CSV hata raporunu indir
            </button>
          </div>
        )}

        {!result.saved && inactiveCount > 0 && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
            {inactiveCount} ürün eksik fiyat veya KDV nedeniyle
            satışa kapalı kaydedilecek.
          </p>
        )}

        {!result.saved && previewRows.length > 100 && (
          <p className="text-xs text-muted-foreground">
            Büyük aktarımlar bağımsız 100 satırlık gruplarla kaydedilir.
            Bağlantı kesilirse önceki başarılı gruplar korunabilir.
          </p>
        )}
      </section>
      <p role="status">{result.saved ? result.preview.filter(p => !p.skipped).length + " işlendi, " + result.preview.filter(p => p.skipped).length + " atlandı" : invalid + " hatalı satır · Henüz kayıt yapılmadı"}</p>
      {result.preview.slice(0, 200).map((p,i) => <p key={i} className="border-b py-1 text-sm">
        {i+2}. {p.barcode} · {p.previous || "Yeni"} → {p.name} · {p.salePrice || "Belirtilmedi"} TL · KDV: {p.vatRate || "Belirtilmedi"}
        {p.incomplete && !p.skipped && (
          <strong className="ml-2 text-amber-700">Pasif ürün</strong>
        )} <strong>{p.skipped ? "Atlandı — mevcut barkod" : p.error}</strong>
      </p>)}
      {result.preview.length > 200 && (
        <p>İlk 200 satır gösteriliyor. Toplam: {result.preview.length}</p>
      )}
      {!invalid && !result.saved && <button className="bg-emerald-700 font-semibold text-white" onClick={() => submit(true)}>Tüm satırları onayla ve kaydet</button>}
    </>}
  </fieldset>;
}
