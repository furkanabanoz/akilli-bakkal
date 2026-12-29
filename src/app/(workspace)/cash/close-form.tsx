"use client";

import { useState } from "react";
import Decimal from "decimal.js";
import { useFormStatus } from "react-dom";
import { getOfflineDb } from "@/lib/offline/db";
import { closeCashSession } from "./actions";

function CloseButton() {
  const { pending } = useFormStatus();
  return <button disabled={pending} className="min-h-11 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 hover:bg-gray-800">
    {pending ? "Kontrol ediliyor…" : "Kasayı kapat"}
  </button>;
}

export default function CashCloseForm({ sessionId, storeId, canApproveDifference, expectedAmount }: {
  sessionId: string; storeId: string; canApproveDifference: boolean; expectedAmount?: string;
}) {
  const [error, setError] = useState("");
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");

  const normalized = counted.trim().replace(",", ".");
  const difference = expectedAmount !== undefined && /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(normalized)
    ? new Decimal(normalized).minus(expectedAmount) : null;

  async function submit(data: FormData) {
    setError("");
    try {
      const db = getOfflineDb();
      const [operations, checkouts] = await Promise.all([
        db.operations.where("status").anyOf("PENDING", "SYNCING", "FAILED", "CONFLICT")
          .filter(operation => operation.storeId === storeId && operation.type === "SALE" &&
            (operation.cashSessionId === sessionId || !operation.cashSessionId)).count(),
        db.onlineCheckouts.filter(checkout => checkout.storeId === storeId).count(),
      ]);
      if (operations || checkouts) {
        setError("Bu tarayıcıda aktarılmamış veya sonucu belirsiz satış var. Kapatmadan önce POS üzerinden inceleyin.");
        return;
      }
    } catch {
      setError("Yerel satış kuyruğu denetlenemedi. Kasa kapatılmadı.");
      return;
    }
    await closeCashSession(data);
  }

  return <form action={submit} className="grid min-w-0 gap-3">
    <input type="hidden" name="sessionId" value={sessionId} />
    <label className="min-w-0 text-sm font-medium">Sayılan nakit
      <input name="countedAmount" value={counted} onChange={event => setCounted(event.target.value)} required inputMode="decimal" placeholder="0,00" className="mt-1 w-full rounded-lg border px-3 py-2.5" />
    </label>
    {difference !== null && <div aria-live="polite" className={`rounded-lg border p-3 text-sm ${difference.isZero() ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
      <p className="font-semibold">{difference.isZero() ? "Sayım denk" : `${difference.gt(0) ? "Kasa fazlası" : "Kasa eksiği"}: ${difference.abs().toNumber().toLocaleString("tr-TR", { style: "currency", currency: "TRY" })}`}</p>
      {!difference.isZero() && <p className="mt-1">{canApproveDifference ? "Kasa farkı için açıklama girin." : "Kasa farkı varsa yönetici onayı gerekir."}</p>}
      <p className="mt-1 text-xs">Önizleme; kesin fark kapanış sırasında yeniden hesaplanır.</p>
    </div>}
    {canApproveDifference && <label className="w-full text-sm">Fark açıklaması (fark varsa)
      <input name="differenceNote" value={note} onChange={event => setNote(event.target.value)} maxLength={300} className="mt-1 w-full rounded-lg border px-3 py-2" />
    </label>}
    <CloseButton />
    <p className="w-full rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Kapanıştan önce tüm cihazlardaki bekleyen satışları aktarın. Aktarılmayan nakit satışlar kasa farkına neden olabilir.</p>
    {error && <p role="alert" className="w-full text-sm text-red-700">{error}</p>}
  </form>;
}
