"use client";
import { useEffect, useRef, useState } from "react";
import Decimal from "decimal.js";
import { getOfflineDb } from "@/lib/offline/db";
import { collectPosCustomerPayment } from "./pos-tools-actions";

type Customer = { id: string; name: string; balance: string };
export default function PosCollection({ storeId, userId, offline, disabled, onOpen, onCollected }: {
  storeId: string; userId: string; offline: boolean; disabled: boolean;
  onOpen: (open: boolean) => void; onCollected: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Customer[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("CASH");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [requestBusy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const busy = requestBusy || loading;
  const [message, setMessage] = useState("");
  const inFlight = useRef(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void Promise.resolve().then(() => getOfflineDb().posPaymentAttempts.get([storeId, userId])).then((saved) => {
      if (!active) return;
      if (!saved) { setPending(false); setMessage(""); return; }
      setCustomer({ id: saved.fields.customerId, name: saved.fields.customerName, balance: saved.fields.balance });
      setAmount(saved.fields.amount); setMethod(saved.fields.method); setNote(saved.fields.note);
      setPending(true); setMessage("Önceki tahsilatın sonucu doğrulanmalı. Aynı işlem anahtarı kullanılacak.");
    }).catch(() => { if (active) setMessage("Yerel işlem kaydı okunamadı."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, storeId, userId]);
  useEffect(() => {
    if (!open || offline || pending || query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetch(`/api/customers/search?q=${encodeURIComponent(query)}`, { cache: "no-store", signal: controller.signal })
        .then(async (response) => { if (!response.ok) throw Error(); return response.json(); })
        .then((data) => { if (!controller.signal.aborted) setResults(data.customers); })
        .catch(() => { if (!controller.signal.aborted) setMessage("Müşteri araması yapılamadı."); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, query, pending, offline]);
  async function submit() {
    if (offline || inFlight.current || !customer) return;
    const value = amount.trim().replace(",", ".");
    if (!/^\d+(?:\.\d{1,2})?$/.test(value) || new Decimal(value).lte(0) ||
      (!pending && new Decimal(value).gt(customer.balance))) { setMessage("Tahsilat tutarı pozitif ve mevcut borcu aşmayacak şekilde olmalı."); return; }
    inFlight.current = true; setBusy(true); setMessage("");
    const db = getOfflineDb(); const owner = crypto.randomUUID(); const scope: [string, string] = [storeId, userId];
    let claimedId: string | null = null;
    try {
      const attempt = await db.transaction("rw", db.posPaymentAttempts, async () => {
        const saved = await db.posPaymentAttempts.get(scope);
        if (saved && saved.leaseUntil > Date.now()) throw Error("Tahsilat başka sekmede işleniyor. Bekleyin.");
        const record = { storeId, userId, id: saved?.id ?? crypto.randomUUID(), owner, leaseUntil: Date.now() + 60_000,
          fields: saved?.fields ?? { customerId: customer.id, customerName: customer.name, balance: customer.balance,
            amount: value, method, note } };
        await db.posPaymentAttempts.put(record); return record;
      });
      claimedId = attempt.id; setPending(true);
      const form = new FormData();
      for (const [key, val] of Object.entries(attempt.fields)) form.set(key, val);
      form.set("idempotencyKey", attempt.id);
      const result = await collectPosCustomerPayment(form);
      const cleared = await db.transaction("rw", db.posPaymentAttempts, async () => {
        const saved = await db.posPaymentAttempts.get(scope);
        if (saved?.id !== attempt.id || saved.owner !== owner) return false;
        await db.posPaymentAttempts.delete(scope); return true;
      });
      if (!cleared) { setMessage("İşlem başka sekmede doğrulanıyor. Tekrar tahsilat açmayın."); return; }
      setPending(false);
      if (result.success) {
        setCustomer({ ...customer, balance: result.balance ?? customer.balance }); setAmount("");
        setMessage("Tahsilat tamamlandı."); onCollected();
      } else setMessage(result.error ?? "Tahsilat yapılamadı.");
    } catch (error) {
      setMessage(claimedId ? "Sonuç alınamadı. Yeni tahsilat açmadan aynı işlemi doğrulayın."
        : error instanceof Error ? error.message : "İşlem kaydedilemedi; gönderilmedi.");
    } finally {
      await db.transaction("rw", db.posPaymentAttempts, async () => {
        const saved = await db.posPaymentAttempts.get(scope);
        if (saved?.owner === owner) await db.posPaymentAttempts.update(scope, { owner: null, leaseUntil: 0 });
      }).catch(() => undefined);
      inFlight.current = false; setBusy(false);
    }
  }
  function toggle(value: boolean) { if (value) setLoading(true); setOpen(value); onOpen(value); }
  return <>
    <button type="button" disabled={offline || disabled} title={offline ? "Tahsilat yalnızca online yapılabilir" : "Müşteri borç tahsilatı"}
      onClick={() => toggle(true)} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold disabled:opacity-40">Borç tahsil et</button>
    {open && <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-3">
      <section role="dialog" aria-modal="true" aria-label="Hızlı borç tahsilatı" className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 text-sm text-gray-900 dark:bg-gray-900 dark:text-gray-100">
        <div className="flex justify-between"><h3 className="font-bold">Hızlı borç tahsilatı</h3><button type="button" disabled={busy} onClick={() => toggle(false)}>Kapat</button></div>
        <input aria-label="Tahsilat müşterisi ara" value={query} disabled={pending || busy || offline} onChange={(e) => { setQuery(e.target.value); setResults([]); }} placeholder="Müşteri ara" className="w-full rounded border bg-transparent p-2" />
        {!pending && results.map((item) => <button key={item.id} type="button" disabled={busy || offline} className="block w-full p-2 text-left" onClick={() => { setCustomer(item); setResults([]); }}>{item.name} · {item.balance} TL</button>)}
        {customer && <p>{customer.name} · Borç: <strong>{customer.balance} TL</strong></p>}
        <div className="flex gap-2"><input aria-label="Tahsilat tutarı" inputMode="decimal" value={amount} disabled={pending || busy || offline} onChange={(e) => setAmount(e.target.value)} className="min-w-0 flex-1 rounded border bg-transparent p-2" />
          <button type="button" disabled={!customer || pending || busy || offline} onClick={() => setAmount(customer!.balance)}>Tamamı</button></div>
        <select aria-label="Tahsilat yöntemi" value={method} disabled={pending || busy || offline} onChange={(e) => setMethod(e.target.value)} className="w-full rounded border bg-transparent p-2"><option value="CASH">Nakit</option><option value="CARD">Kart</option></select>
        <input aria-label="Tahsilat açıklaması" maxLength={300} value={note} disabled={pending || busy || offline} onChange={(e) => setNote(e.target.value)} className="w-full rounded border bg-transparent p-2" placeholder="Açıklama (isteğe bağlı)" />
        {message && <p role="status">{message}</p>}
        <button type="button" disabled={busy || offline || !customer} onClick={() => void submit()} className="w-full rounded bg-emerald-700 p-3 font-semibold text-white disabled:opacity-40">{busy ? "İşleniyor…" : pending ? "Önceki tahsilatı doğrula" : "Tahsilatı kaydet"}</button>
      </section>
    </div>}
  </>;
}
