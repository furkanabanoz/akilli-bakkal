"use client";

import { useActionState } from "react";
import { submitPosition } from "./position-action";

const field = "block min-h-10 w-full rounded-md border px-2";

export default function PositionForm({ operation, requestKey, preparing, owner }: {
  operation: "open" | "apply" | "reverse" | "settle"; requestKey: string; preparing: boolean; owner: boolean;
}) {
  const [state, action, pending] = useActionState(submitPosition, {});
  return (
    <form action={action} className="space-y-3 rounded-lg border p-3">
      <input type="hidden" name="operation" value={operation} />
      <input type="hidden" name="requestKey" value={requestKey} />
      <fieldset disabled={pending} className="space-y-2">
        <legend className="font-semibold">{operation === "open" ? "Pozisyon oluştur" : operation === "apply" ? "Belgeye mahsup et" : operation === "settle" ? "Nakit veya banka ile kapat" : "Ters kayıt oluştur"}</legend>
        {operation === "open" && <>
          <label>Cari türü<select className={field} name="side"><option value="CUSTOMER">Müşteri</option><option value="SUPPLIER">Tedarikçi</option></select></label>
          <label>Cari kimliği<input className={field} name="partyId" required maxLength={128} /></label>
          <label>Bakiye türü<select className={field} name="kind"><option value="ORDER_ADVANCE">Sipariş avansı</option><option value="EXCESS">Fazla tahsilat / ödeme</option><option value="RETURN">İade kaynaklı</option></select></label>
          <label>Kaynak<select className={field} name="origin">
            {preparing ? <option value="OPENING">Negatif devir</option> : <>
              <option value="CASH">Nakit</option><option value="BANK">Banka</option>{owner && <option value="REVIEW">İncelenmiş eski negatif bakiye</option>}
            </>}
          </select></label>
          <label>Belge referansı / inceleme gerekçesi<input className={field} name="reference" required maxLength={200} /></label>
        </>}
        {operation === "apply" && <>
          <label>Pozisyon kimliği<input className={field} name="positionId" required maxLength={128} /></label>
          <label>Satış / alış belgesi kimliği<input className={field} name="documentId" required maxLength={128} /></label>
        </>}
        {operation === "settle" && <>
          <label>Pozisyon kimliği<input className={field} name="positionId" required maxLength={128} /></label>
          <label>Ödeme kanalı<select className={field} name="channel"><option value="BANK">Banka</option><option value="CASH">Nakit</option></select></label>
        </>}
        {operation === "reverse" ? <label>Hareket kimliği<input className={field} name="eventId" required maxLength={128} /></label>
          : <label>Tutar (TL)<input className={field} name="amount" inputMode="decimal" required maxLength={13} /></label>}
        <button className="min-h-10 rounded-md bg-primary px-4 font-medium text-primary-foreground">{pending ? "Kaydediliyor…" : "Kaydet"}</button>
      </fieldset>
      {state.message && <p role={state.error ? "alert" : "status"}>{state.message}</p>}
    </form>
  );
}
