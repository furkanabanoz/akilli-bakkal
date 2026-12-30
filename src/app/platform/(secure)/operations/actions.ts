"use server";
import { requirePlatformAdminForMutation } from "@/lib/saas/admin-auth";
import { revokeOtherPlatformSessions } from "@/lib/saas/platform-session-tools";
import { revalidatePath } from "next/cache";
import type { PlatformActionResult } from "../actions";

export async function closeOtherSessions(_previous:PlatformActionResult, form:FormData):Promise<PlatformActionResult> {
  const actor=await requirePlatformAdminForMutation();
  const requestId=form.get("requestId");
  if (typeof requestId!=="string" || form.get("confirm")!=="yes") return {status:"error",message:"Diğer oturumları kapatmayı onaylayın."};
  try {
    const result=await revokeOtherPlatformSessions(actor,requestId);
    revalidatePath("/platform/operations");
    revalidatePath("/platform/audit");
    return {status:"ok",message:result.replayed?"Bu işlem daha önce tamamlandı.":`${result.closed} diğer oturum kaydı kapatıldı. Bu oturum korunuyor.`};
  }catch{return {status:"error",message:"İşlem tamamlanamadı. Oturumunuzu ve bağlantınızı kontrol edin."};}
}
