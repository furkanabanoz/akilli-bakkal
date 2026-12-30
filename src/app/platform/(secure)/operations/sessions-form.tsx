"use client";
import { useActionState } from "react";
import { closeOtherSessions } from "./actions";
import type { PlatformActionResult } from "../actions";
const initial: PlatformActionResult={status:"idle",message:""};
export default function SessionsForm({ requestId }: {requestId:string}) {
  const [result,action,pending]=useActionState(closeOtherSessions,initial);
  return <form action={action} className="space-y-3"><input type="hidden" name="requestId" value={requestId}/><label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" required name="confirm" value="yes"/>Bu tarayıcı dışındaki kendi yönetici oturumlarımı kapatmayı onaylıyorum.</label><button disabled={pending} className="rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{pending?"Kapatılıyor…":"Diğer oturumları kapat"}</button>{result.message&&<p role={result.status==="error"?"alert":"status"} className="rounded-lg border p-3 text-sm">{result.message}</p>}</form>;
}
