"use server";
import { revalidatePath } from "next/cache";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { ownerServiceCommand, serviceError, type ServiceFormResult } from "@/lib/saas/service-desk";
export async function ownerServiceAction(_previous:ServiceFormResult,form:FormData):Promise<ServiceFormResult>{
  const owner=await requireWorkspaceRole(["OWNER"],"/support");
  try{await ownerServiceCommand(owner,form);revalidatePath("/support");return {status:"ok",message:"Talebiniz kaydedildi."};}catch(error){return serviceError(error);}
}
