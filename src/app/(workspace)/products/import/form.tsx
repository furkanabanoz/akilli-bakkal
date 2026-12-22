"use client";

import { useState } from "react";
import Papa from "papaparse";
import { importProducts } from "./actions";

const fields = ["Barkod", "Ürün adı", "Satış fiyatı", "KDV %"];
const template = [fields, ["2000000000015", "Örnek ürün", "12,50", "10"]];

export default function ImportForm({ categories }: {
  categories: { id: string; name: string }[];
}) {
  const [categoryId, setCategoryId] = useState("");
  const [onlyNew, setOnlyNew] = useState(true);
  const [table, setTable] = useState<string[][]>([]);
  const [mapping, setMapping] = useState([0,1,2,3]);
  const [result, setResult] = useState<Awaited<ReturnType<typeof importProducts>>>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function load(file: File) {
    setBusy(true); setTable([]); setResult(undefined); setMessage("");
    try {
      if (file.size > 1048576) throw new Error();
      let data: string[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { readSheet } = await import("read-excel-file/browser");
        data = (await readSheet(file)).map(row => row.map(cell => String(cell ?? "")));
      } else {
        const csv = Papa.parse<string[]>(await file.text(), { skipEmptyLines: "greedy" });
        if (csv.errors.length) throw new Error();
        data = csv.data;
      }
      if (data.length < 2 || data.length > 101 || data[0].length < 4 || data[0].length > 50 ||
          data.some(row => row.length !== data[0].length)) throw new Error();
      setTable(data);
      setMapping(fields.map((field,i) => data[0].includes(field) ? data[0].indexOf(field) : i));
    } catch { setMessage("Dosya okunamadı. Başlıkları, satır sınırını ve sütun sayılarını kontrol edin."); }
    finally { setBusy(false); }
  }

  async function submit(token?: string) {
    setBusy(true); setMessage("");
    try {
      const next = await importProducts(table.slice(1).map(row => mapping.map(i => row[i])), token, { categoryId, onlyNew });
      setResult(next);
      if (token && !next.saved) setMessage("Veriler değişti. Güncel önizlemeyi inceleyin.");
    } catch { setResult(undefined); setMessage("Sonuç doğrulanamadı. Yeniden denemeden önce ürün listesini kontrol edin."); }
    finally { setBusy(false); }
  }
  const invalid = result?.preview.filter(p => p.error && !p.skipped).length ?? 0;
  return <fieldset disabled={busy} aria-busy={busy} className="min-w-0 space-y-4 rounded-xl border bg-card p-4 text-sm [&_button]:rounded [&_button]:border [&_button]:p-2 [&_button:disabled]:opacity-50">
    <div className="flex flex-wrap items-center gap-4"><span className="w-full font-semibold">1. Şablon indirin veya kendi dosyanızı hazırlayın</span>
      <a className="underline" download="urun.csv" href={"data:text/csv;charset=utf-8," + encodeURIComponent("\uFEFF" + Papa.unparse(template,{ delimiter:";" }))}>CSV şablonu</a>
      <button onClick={async () => {
        const { default: write } = await import("write-excel-file/browser");
        await write(template.map(row => row.map(value => ({ value, type: String })))).toFile("urun.xlsx");
      }}>Excel şablonu</button>
      <label className="grid w-full min-w-0 gap-2 rounded-lg border border-dashed bg-muted/40 p-4 font-medium">2. Doldurulan dosyayı seçin<input className="w-full" type="file" aria-label="Ürün dosyası" accept=".csv,.xlsx" onChange={event => {
        const file = event.target.files?.[0];
        if (file) void load(file);
        event.target.value = "";
      }} /></label>
    </div>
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
        <input type="checkbox" checked={onlyNew}
          onChange={e => {
            setOnlyNew(e.target.checked);
            setResult(undefined);
          }} />
        Yalnızca yeni ürünleri ekle
      </label>
    </div>
    {message && <p role="alert">{message}</p>}
    {table.length > 0 && !result?.saved && <div className="flex flex-wrap gap-3">
      {fields.map((field,i) => <label key={field}>{field} <select className="border p-1" value={mapping[i]}
        onChange={e => { setResult(undefined); setMapping(mapping.map((v,j) => i === j ? Number(e.target.value) : v)); }}>
        {table[0].map((header,j) => <option key={j} value={j}>{j+1}. {header}</option>)}
      </select></label>)}
      <button disabled={new Set(mapping).size !== 4} onClick={() => submit()}>Önizle</button>
    </div>}
    {result && <>
      <p role="status">{result.saved ? result.preview.filter(p => !p.skipped).length + " işlendi, " + result.preview.filter(p => p.skipped).length + " atlandı" : invalid + " hatalı satır · Henüz kayıt yapılmadı"}</p>
      {result.preview.map((p,i) => <p key={i} className="border-b py-1 text-sm">
        {i+2}. {p.barcode} · {p.previous || "Yeni"} → {p.name} · {p.salePrice} TL · %{p.vatRate} <strong>{p.skipped ? "Atlandı — mevcut barkod" : p.error}</strong>
      </p>)}
      {!invalid && !result.saved && <button className="bg-emerald-700 font-semibold text-white" onClick={() => submit(result.token)}>Tüm satırları onayla ve kaydet</button>}
    </>}
  </fieldset>;
}
