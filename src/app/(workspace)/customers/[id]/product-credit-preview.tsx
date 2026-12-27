"use client";
import { useState } from "react";
import { previewCustomerProductCredit, settleCustomerProductCredit } from "../product-credit-actions";

export default function ProductCreditPreview({ customerId, lines }: { customerId: string; lines: { id: string; name: string; quantity: string; unit: string }[] }) {
  const [quantities, setQuantities] = useState<Record<string,string>>({});
  const [result, setResult] = useState<Awaited<ReturnType<typeof previewCustomerProductCredit>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState<"CASH" | "CARD">("CASH");
  const [attempt, setAttempt] = useState<{ key: string; method: "CASH" | "CARD" } | null>(null);
  const [paymentError, setPaymentError] = useState("");
  const [paid, setPaid] = useState(false);
  async function pay() {
    if (busy || paid || !result?.ok || result.requiresDocument) return;
    const request = attempt ?? { key: crypto.randomUUID(), method };
    setAttempt(request); setBusy(true); setPaymentError("");
    try {
      const response = await settleCustomerProductCredit(customerId, result.items.map(i => ({ id: i.id, quantity: i.quantity })), result.total, result.fingerprint, request.method, request.key);
      if (response.ok) setPaid(true);
      else setPaymentError(response.error);
    } catch { setPaymentError("Tahsilat sonucu alınamadı. Aynı işlemle tekrar deneyin."); }
    finally { setBusy(false); }
  }
  async function calculate(all: boolean) {
    if (attempt || paid) return;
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
      <input aria-label={l.name + " ödeme miktarı"} className="w-24 rounded border p-2" type="number" min="0" max={l.quantity} step={l.unit === "PIECE" ? "1" : "0.001"} disabled={busy || !!attempt || paid} value={quantities[l.id] ?? ""} onChange={e => { setQuantities(q => ({...q, [l.id]: e.target.value})); setResult(null); }} />
    </label>)}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy || !!attempt || paid} onClick={() => void calculate(false)} className="rounded border px-3 py-2">Seçilenleri hesapla</button>
      <button type="button" disabled={busy || !!attempt || paid} onClick={() => void calculate(true)} className="rounded border px-3 py-2">Tüm borcu hesapla</button>
    </div>
    {busy && <p role="status">Hesaplanıyor…</p>}
    {result && (result.ok ? <div aria-live="polite"><p className="text-xl font-semibold">{result.total} TL</p>{result.requiresDocument && <p role="status" className="text-sm">Fiyat farkı belgesi gerekli. Artış: {result.increase} TL · Düşüş: {result.decrease} TL</p>}{!result.requiresDocument && !paid && <div className="mt-3 space-y-2">
      <label className="block text-sm">Ödeme yöntemi <select value={method} disabled={busy || !!attempt} onChange={e => setMethod(e.target.value === "CARD" ? "CARD" : "CASH")} className="rounded border p-2"><option value="CASH">Nakit</option><option value="CARD">Kart</option></select></label>
      <button type="button" disabled={busy} onClick={() => void pay()} className="rounded border px-3 py-2">{attempt ? "Aynı tahsilatı tekrar doğrula" : result.total + " TL tahsil et"}</button>
    </div>}
    {paymentError && <p role="alert">{paymentError}</p>}
    {paid && <p role="status">Tahsilat kaydedildi. Kalan ürünleri görmek için sayfayı yenileyin.</p>}</div> : <p role="alert">{result.error}</p>)}
  </div>;
}
