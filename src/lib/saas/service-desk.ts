import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { PLATFORM_IDENTITY_ISSUER } from "./admin-auth-crypto";
import type { PlatformAdmin } from "./admin-auth";

export const serviceCategories = { TECHNICAL: "Teknik sorun", BILLING: "Abonelik ve ödeme", ONBOARDING: "Kurulum", FEATURE: "Öneri", OTHER: "Diğer" } as const;
export const serviceStatus = { OPEN: "Yanıt bekliyor", WAITING_CUSTOMER: "Müşteri yanıtı bekleniyor", CLOSED: "Kapalı" } as const;
export const servicePriority = { NORMAL: "Normal", HIGH: "Yüksek", URGENT: "Acil" } as const;
export function serviceDeskEnabled() { return process.env.SAAS_SERVICE_DESK_ENABLED === "true"; }
type Owner = {id:string; storeId:string; authVersion:number};
type Tx = Prisma.TransactionClient;
export type ServiceFormResult = { status:"idle"|"ok"|"error"; message:string };
function input(value:unknown, min:number, max:number) {
  if(typeof value !== "string" || value.trim().length<min || value.trim().length>max || value.includes("\0")) throw new Error("INVALID_INPUT");
  return value.trim();
}
function request(value:unknown) {
  if(typeof value!=="string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new Error("INVALID_REQUEST");
  return value;
}
function member<T extends Record<string,string>>(values:T, value:unknown):keyof T & string {
  if(typeof value!=="string" || !Object.hasOwn(values,value)) throw new Error("INVALID_INPUT");
  return value as keyof T & string;
}
function enabled(){if(!serviceDeskEnabled())throw new Error("SERVICE_DISABLED");}
async function ownerLock(tx:Tx, actor:Owner) {
  const valid=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.id} AND "storeId"=${actor.storeId} AND "authVersion"=${actor.authVersion} AND active=true AND "emailVerified"=true AND role='OWNER' FOR SHARE`;
  if(valid.length!==1)throw new Error("FORBIDDEN");
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"saas:support:store:"+actor.storeId},0))`;
}
async function lockTicket(tx:Tx,id:string,storeId?:string) {
  const rows=await tx.$queryRaw<{id:string;status:keyof typeof serviceStatus}[]>`SELECT id,status FROM "SaasSupportTicket" WHERE id=${id} ${storeId===undefined?Prisma.empty:Prisma.sql`AND "storeId"=${storeId}`} FOR UPDATE`;
  if(rows.length!==1)throw new Error("NOT_FOUND");
  return rows[0];
}
async function adminCommand(actor:PlatformAdmin, requestId:string, action:string, targetType:string, targetId:string, payload:unknown, mutate:(tx:Tx)=>Promise<void>) {
  enabled();
  const requestHash=createHash("sha256").update(JSON.stringify([action,targetType,targetId,payload])).digest("hex");
  return prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"saas:request:"+requestId},0))`;
    const admins=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "SaasPlatformAdmin" WHERE id=${actor.id} AND active=true AND "identityIssuer"=${PLATFORM_IDENTITY_ISSUER} FOR SHARE`;
    const sessions=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "SaasPlatformSession" WHERE id=${actor.sessionId} AND "adminId"=${actor.id} AND "expiresAt" > (clock_timestamp() AT TIME ZONE 'UTC') FOR SHARE`;
    if(admins.length!==1||sessions.length!==1)throw new Error("FORBIDDEN");
    const prior=await tx.saasPlatformAudit.findUnique({where:{requestId}});
    if(prior){if(prior.actorId!==actor.id||prior.requestHash!==requestHash||prior.action!==action||prior.targetId!==targetId)throw new Error("REPLAY_CONFLICT");return;}
    await mutate(tx);
    await tx.saasPlatformAudit.create({data:{actorId:actor.id,action,targetType,targetId,requestId,requestHash}});
  });
}
export async function ownerServiceCommand(actor:Owner, form:FormData) {
  enabled();
  const id=request(form.get("requestId")), op=form.get("op");
  return prisma.$transaction(async tx=>{
    await ownerLock(tx,actor);
    if(op==="create") {
      const subject=input(form.get("subject"),5,160), body=input(form.get("body"),5,4000), category=member(serviceCategories,form.get("category"));
      const prior=await tx.saasSupportTicket.findUnique({where:{id},include:{messages:{where:{id}}}});
      if(prior){if(prior.ownerId!==actor.id||prior.storeId!==actor.storeId||prior.subject!==subject||prior.category!==category||prior.messages[0]?.body!==body)throw new Error("REPLAY_CONFLICT");return;}
      const since=new Date(Date.now()-86400000);
      if(await tx.saasSupportTicket.count({where:{storeId:actor.storeId,createdAt:{gte:since}}})>=10)throw new Error("LIMIT");
      await tx.saasSupportTicket.create({data:{id,storeId:actor.storeId,ownerId:actor.id,subject,category,messages:{create:{id,ownerId:actor.id,body}}}});
    } else if(op==="reply"){
      const ticketId=request(form.get("ticketId")), body=input(form.get("body"),1,4000);
      const ticket=await lockTicket(tx,ticketId,actor.storeId);
      const prior=await tx.saasSupportMessage.findUnique({where:{id}});
      if(prior){if(prior.ownerId!==actor.id||prior.ticketId!==ticketId||prior.body!==body)throw new Error("REPLAY_CONFLICT");return;}
      if(ticket.status==="CLOSED")throw new Error("CLOSED");
      if(await tx.saasSupportMessage.count({where:{ticketId,ownerId:{not:null},createdAt:{gte:new Date(Date.now()-86400000)}}})>=50)throw new Error("LIMIT");
      await tx.saasSupportMessage.create({data:{id,ticketId,ownerId:actor.id,body}});
      await tx.saasSupportTicket.update({where:{id:ticketId},data:{status:"OPEN"}});
    } else throw new Error("INVALID_INPUT");
  });
}
export async function adminServiceCommand(actor:PlatformAdmin, form:FormData) {
  const id=request(form.get("requestId")), op=form.get("op");
  if(op==="reply"){
    const ticketId=request(form.get("ticketId")),body=input(form.get("body"),1,4000);
    return adminCommand(actor,id,"SUPPORT_REPLY","SUPPORT_TICKET",ticketId,body,async tx=>{
      const ticket=await lockTicket(tx,ticketId);
      if(ticket.status==="CLOSED")throw new Error("CLOSED");
      await tx.saasSupportMessage.create({data:{id,ticketId,adminId:actor.id,body}});
      await tx.saasSupportTicket.update({where:{id:ticketId},data:{status:"WAITING_CUSTOMER"}});
    });
  }
  if(op==="status"){
    const ticketId=request(form.get("ticketId")),status=member(serviceStatus,form.get("status")),priority=member(servicePriority,form.get("priority"));
    return adminCommand(actor,id,"SUPPORT_STATUS","SUPPORT_TICKET",ticketId,[status,priority],async tx=>{
      await lockTicket(tx,ticketId);await tx.saasSupportTicket.update({where:{id:ticketId},data:{status,priority}});
    });
  }
  if(op==="announcement"){
    const title=input(form.get("title"),5,160),body=input(form.get("body"),5,4000),storeId=form.get("storeId")==="ALL"?null:input(form.get("storeId"),1,128);
    return adminCommand(actor,id,"ANNOUNCEMENT_DRAFT","ANNOUNCEMENT",id,[title,body,storeId],async tx=>{
      await tx.saasAnnouncement.create({data:{id,adminId:actor.id,storeId,title,body}});
    });
  }
  if(op==="publish"||op==="archive"){
    if(op==="publish"&&form.get("confirm")!=="yes")throw new Error("INVALID_INPUT");
    const announcementId=request(form.get("announcementId"));
    return adminCommand(actor,id,op==="publish"?"ANNOUNCEMENT_PUBLISH":"ANNOUNCEMENT_ARCHIVE","ANNOUNCEMENT",announcementId,null,async tx=>{
      const row=await tx.$queryRaw<{id:string;publishedAt:Date|null;archivedAt:Date|null}[]>`SELECT id,"publishedAt","archivedAt" FROM "SaasAnnouncement" WHERE id=${announcementId} FOR UPDATE`;
      if(row.length!==1||row[0].archivedAt||op==="publish"&&row[0].publishedAt)throw new Error("INVALID_STATE");
      await tx.saasAnnouncement.update({where:{id:announcementId},data:op==="publish"?{publishedAt:new Date()}:{archivedAt:new Date()}});
    });
  }
  throw new Error("INVALID_INPUT");
}
export function serviceError(error:unknown):ServiceFormResult {
  const message=error instanceof Error?error.message:"";
  return {status:"error",message:message==="LIMIT"?"Günlük destek sınırı doldu.":message==="CLOSED"?"Talep kapalı.":message==="INVALID_INPUT"?"Alanları kontrol edin.":"İşlem tamamlanamadı. Sayfayı yenileyip tekrar deneyin."};
}
