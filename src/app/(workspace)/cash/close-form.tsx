"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { getOfflineDb } from "@/lib/offline/db";
import { closeCashSession } from "./actions";

function CloseButton() {
  const { pending } = useFormStatus();
  return <button disabled={pending} className="rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
    {pending ? "Kontrol ediliyor…" : "Kasayı kapat"}
  </button>;
}

export default function CashCloseForm({ sessionId, storeId, canApproveDifference }: {
  sessionId: string; storeId: string; canApproveDifference: boolean;
}) {
  const [error, setError] = useState("");
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");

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

  return <form action={submit} className="flex min-w-0 flex-wrap items-end gap-2 sm:col-span-2 xl:col-span-1">
    <input type="hidden" name="sessionId" value={sessionId} />
    <label className="min-w-36 flex-1 text-sm font-medium">Sayılan nakit
      <input name="countedAmount" value={counted} onChange={event => setCounted(event.target.value)} required inputMode="decimal" placeholder="0,00" className="mt-1 w-full rounded-lg border px-3 py-2.5" />
    </label>
    {canApproveDifference && <label className="w-full text-sm">Fark açıklaması (fark varsa)
      <input name="differenceNote" value={note} onChange={event => setNote(event.target.value)} maxLength={300} className="mt-1 w-full rounded-lg border px-3 py-2" />
    </label>}
    <CloseButton />
    <p className="w-full rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Kapanıştan önce tüm cihazlardaki bekleyen satışları aktarın. Aktarılmayan nakit satışlar kasa farkına neden olabilir.</p>
    {error && <p role="alert" className="w-full text-sm text-red-700">{error}</p>}
  </form>;
}
