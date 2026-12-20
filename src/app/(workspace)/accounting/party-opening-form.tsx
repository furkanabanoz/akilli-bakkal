"use client";

import { useActionState, useState } from "react";
import { submitPartyOpening } from "./party-opening-actions";

export default function PartyOpeningForm({ correction = false }: { correction?: boolean }) {
  const [state, action, pending] = useActionState(submitPartyOpening, {});
  const [csv, setCsv] = useState("");
  const [fileError, setFileError] = useState("");
  const [type, setType] = useState("CUSTOMER");
  const [partyId, setPartyId] = useState("");
  const [balance, setBalance] = useState("");
  const [note, setNote] = useState("");
  return (
    <details className="rounded-xl border border-border bg-card p-4 text-card-foreground">
      <summary className="min-h-10 cursor-pointer font-semibold">{correction ? "Mevcut cari devri düzelt" : "Müşteri ve tedarikçi devir bakiyeleri"}</summary>
      <form action={action} className="mt-2 grid gap-3 text-sm">
        {correction && <input type="hidden" name="mode" value="correction" />}
        <p className="text-muted-foreground">Tutar hedef bakiyedir. Düzeltmek için yeni tutarı girin; fark karşı fişle kaydedilir. Karşı hesap: 500 Sermaye.</p>
        {correction && <p className="text-muted-foreground">Yalnızca normal hareketi olmayan mevcut devirler düzeltilebilir. Yeni fiş bugünün tarihini taşır; eski fişler değiştirilmez.</p>}
        <fieldset disabled={pending || !!csv.trim()} className="grid gap-3 sm:grid-cols-3">
          <label>Cari türü<select name="type" value={type} onChange={event => setType(event.target.value)} className="block min-h-11 w-full rounded-lg border px-2">
            <option value="CUSTOMER">Müşteri</option><option value="SUPPLIER">Tedarikçi</option>
          </select></label>
          <label>Cari kimliği<input name="partyId" value={partyId} onChange={event => setPartyId(event.target.value)} maxLength={128}
            className="block min-h-11 w-full rounded-lg border px-2" /></label>
          <label>Hedef bakiye (TL)<input name="balance" value={balance} onChange={event => setBalance(event.target.value)} inputMode="decimal" maxLength={13}
            className="block min-h-11 w-full rounded-lg border px-2" /></label>
        </fieldset>
        <p className="text-muted-foreground">Cari kimliğini ilgili müşteri veya tedarikçi sayfasının adresindeki son bölümden alın.</p>
        <label>CSV dosyası (en fazla 100 satır)
          <input type="file" accept=".csv,text/csv" className="mt-1 block w-full" disabled={pending} onChange={async event => {
            const file = event.target.files?.[0];
            setFileError("");
            if (!file) return;
            if (file.size > 32_000) { setCsv(""); setFileError("Dosya en fazla 32 KB olabilir."); return; }
            try { setCsv(await file.text()); } catch { setCsv(""); setFileError("CSV dosyası okunamadı."); }
          }} />
        </label>
        <label>CSV içeriği<textarea name="csv" value={csv} readOnly={pending}
          onChange={event => { setCsv(event.target.value); setFileError(""); }} maxLength={32000}
          placeholder={"type;id;balance\nCUSTOMER;cari-kimliği;150,00"} rows={4} className="mt-1 block w-full rounded-lg border p-2 font-mono" /></label>
        <label>Açılış gerekçesi<input name="note" required minLength={10} maxLength={300} value={note}
          onChange={event => setNote(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border px-2" /></label>
        {(state.error || fileError) && <p role="alert" className="text-red-700 dark:text-red-300">{fileError || state.error}</p>}
        {state.applied !== undefined && <p role="status">{state.applied} bakiye farkı işlendi.</p>}
        {state.token && state.rows && (
          <div role="region" aria-label="Devir önizlemesi" tabIndex={0} className="max-h-72 overflow-auto rounded-lg border">
            <table className="w-full text-left tabular-nums">
              <thead><tr><th scope="col" className="px-3">Cari</th><th scope="col" className="px-3">Önceki (TL)</th><th scope="col" className="px-3">Hedef (TL)</th></tr></thead>
              <tbody>{state.rows.map(row => <tr key={row.type + row.id} className="border-t">
                <td className="px-3">{row.name} · {row.type === "CUSTOMER" ? "Müşteri" : "Tedarikçi"}</td>
                <td className="px-3">{row.previous.replace(".", ",")}</td><td className="px-3">{row.balance.replace(".", ",")}</td>
              </tr>)}</tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={pending || !!fileError} className="min-h-11 rounded-lg border px-4 font-medium">{pending ? "İşleniyor…" : "Önizle"}</button>
          {state.token && <button type="submit" name="commit" value={state.token} disabled={pending || !!fileError}
            className="min-h-11 rounded-lg bg-primary px-4 font-medium text-primary-foreground">Önizlemeyi onayla ve kaydet</button>}
        </div>
      </form>
    </details>
  );
}
