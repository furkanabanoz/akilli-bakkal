"use client";
import { useState } from "react";
import { previewCustomerProductCredit } from "../product-credit-actions";

export default function ProductCreditPreview({ customerId, lines }: { customerId: string; lines: { id: string; name: string; quantity: string; unit: string }[] }) {
  const [quantities, setQuantities] = useState<Record<string,string>>({});
  const [result, setResult] = useState<Awaited<ReturnType<typeof previewCustomerProductCredit>> | null>(null);
  const [busy, setBusy] = useState(false);
  async function calculate(all: boolean) {
    setBusy(true); setResult(null);
    try {
      setResult(await previewCustomerProductCredit(customerId, lines.flatMap(l => {
        const quantity = all ? l.quantity : quantities[l.id]?.trim().replace(",", ".");
        return quantity && Number(quantity) > 0 ? [{ id: l.id, quantity }] : [];
      })));
    } catch { setResult({ ok: false, error: "Hesaplama başarısız. Tekrar deneyin." }); }
    finally { setBusy(false); }
  }
  return <div className="mt-4 space-y-3">
    <p className="text-sm">Ödenecek ürün miktarlarını girin veya tüm borcu hesaplayın.</p>
    {lines.map(l => <label key={l.id} className="flex items-center justify-between gap-3 text-sm">
      <span>{l.name} · Kalan: {l.quantity} {l.unit}</span>
      <input aria-label={l.name + " ödeme miktarı"} className="w-24 rounded border p-2" type="number" min="0" max={l.quantity} step={l.unit === "PIECE" ? "1" : "0.001"} disabled={busy} value={quantities[l.id] ?? ""} onChange={e => { setQuantities(q => ({...q, [l.id]: e.target.value})); setResult(null); }} />
    </label>)}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy} onClick={() => void calculate(false)} className="rounded border px-3 py-2">Seçilenleri hesapla</button>
      <button type="button" disabled={busy} onClick={() => void calculate(true)} className="rounded border px-3 py-2">Tüm borcu hesapla</button>
    </div>
    {busy && <p role="status">Hesaplanıyor…</p>}
    {result && (result.ok ? <div aria-live="polite"><p className="text-xl font-semibold">{result.total} TL</p>{result.requiresDocument && <p role="status" className="text-sm">Fiyat farkı belgesi gerekli. Artış: {result.increase} TL · Düşüş: {result.decrease} TL</p>}<p className="text-sm">Güncel fiyat önizlemesi. Henüz tahsilat yapılmaz.</p></div> : <p role="alert">{result.error}</p>)}
  </div>;
}
