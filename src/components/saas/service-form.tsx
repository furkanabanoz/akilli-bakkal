"use client";
import { useActionState } from "react";
import type { ServiceFormResult } from "@/lib/saas/service-desk";
type Props={action:(previous:ServiceFormResult,form:FormData)=>Promise<ServiceFormResult>;requestId:string;op:string;label:string;children?:React.ReactNode};
export default function ServiceForm({action,requestId,op,label,children}:Props){
  const [result,submit,pending]=useActionState<ServiceFormResult,FormData>(action,{status:"idle",message:""});
  return <form action={submit} className="space-y-3"><input type="hidden" name="requestId" value={requestId}/><input type="hidden" name="op" value={op}/>{children}<button disabled={pending||result.status==="ok"} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{pending?"Kaydediliyor…":label}</button>{result.message&&<p role={result.status==="error"?"alert":"status"} className="rounded-lg border p-3 text-sm">{result.message}{result.status==="ok"&&" Yeni işlem için sayfayı yenileyebilirsiniz."}</p>}</form>;
}
