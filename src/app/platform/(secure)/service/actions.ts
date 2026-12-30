"use server";
import { revalidatePath } from "next/cache";
import { requirePlatformAdminForMutation } from "@/lib/saas/admin-auth";
import { adminServiceCommand, serviceError, type ServiceFormResult } from "@/lib/saas/service-desk";
export async function platformServiceAction(_previous:ServiceFormResult,form:FormData):Promise<ServiceFormResult>{
  const admin=await requirePlatformAdminForMutation();
  try{await adminServiceCommand(admin,form);revalidatePath("/platform/service");revalidatePath("/platform/audit");return {status:"ok",message:"İşlem kaydedildi."};}catch(error){return serviceError(error);}
}
