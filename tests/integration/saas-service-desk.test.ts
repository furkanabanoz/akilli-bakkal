import { randomUUID, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
import { prisma } from "@/lib/prisma";
import { PLATFORM_IDENTITY_ISSUER } from "@/lib/saas/admin-auth-crypto";
import { adminServiceCommand, ownerServiceCommand, serviceDeskEnabled } from "@/lib/saas/service-desk";
import { platformAnalytics } from "@/lib/saas/platform-analytics";
const previous=process.env.SAAS_SERVICE_DESK_ENABLED;
beforeAll(()=>{process.env.SAAS_SERVICE_DESK_ENABLED="true";});
afterAll(async()=>{if(previous===undefined)delete process.env.SAAS_SERVICE_DESK_ENABLED;else process.env.SAAS_SERVICE_DESK_ENABLED=previous;await prisma.$disconnect();});
async function owner(){
  const store=await prisma.store.create({data:{name:"Service test "+randomUUID()}});
  return prisma.user.create({data:{name:"Test owner",email:randomUUID()+"@example.invalid",passwordHash:"fixture",storeId:store.id,role:"OWNER"},select:{id:true,storeId:true,authVersion:true}});
}
async function admin(){
  const a=await prisma.saasPlatformAdmin.create({data:{identityIssuer:PLATFORM_IDENTITY_ISSUER,identitySubject:randomUUID(),active:true}});
  const s=await prisma.saasPlatformSession.create({data:{adminId:a.id,tokenHash:randomBytes(32).toString("hex"),expiresAt:new Date(Date.now()+600000)}});
  return {id:a.id,identitySubject:a.identitySubject,sessionId:s.id};
}
function form(op:string,fields:Record<string,string>,requestId=randomUUID()){const f=new FormData();for(const [k,v] of Object.entries({op,requestId,...fields}))f.set(k,v);return f;}
describe("service desk PostgreSQL",()=>{
  it("creates a scoped idempotent ticket, rejects foreign owners, handles admin and owner replies, closes and protects audit",async()=>{
    const [a,b,manager]=await Promise.all([owner(),owner(),admin()]);
    const ticketId=randomUUID(),create=form("create",{subject:"Test ticket",category:"TECHNICAL",body:"Test body content"},ticketId);
    await Promise.all([ownerServiceCommand(a,create),ownerServiceCommand(a,create)]);
    expect(await prisma.saasSupportTicket.count({where:{id:ticketId,storeId:a.storeId}})).toBe(1);
    expect(await prisma.saasSupportMessage.count({where:{ticketId}})).toBe(1);
    await expect(ownerServiceCommand(b,create)).rejects.toThrow("REPLAY_CONFLICT");
    await expect(ownerServiceCommand(b,form("reply",{ticketId,body:"Cross tenant"}))).rejects.toThrow("NOT_FOUND");
    const replyId=randomUUID(),reply=form("reply",{ticketId,body:"Admin response"},replyId);
    await Promise.all([adminServiceCommand(manager,reply),adminServiceCommand(manager,reply)]);
    expect((await prisma.saasSupportTicket.findUniqueOrThrow({where:{id:ticketId}})).status).toBe("WAITING_CUSTOMER");
    expect(await prisma.saasPlatformAudit.count({where:{requestId:replyId,action:"SUPPORT_REPLY"}})).toBe(1);
    await ownerServiceCommand(a,form("reply",{ticketId,body:"Owner reply"}));
    expect((await prisma.saasSupportTicket.findUniqueOrThrow({where:{id:ticketId}})).status).toBe("OPEN");
    await adminServiceCommand(manager,form("status",{ticketId,status:"CLOSED",priority:"URGENT"}));
    await expect(ownerServiceCommand(a,form("reply",{ticketId,body:"closed"}))).rejects.toThrow("CLOSED");
    await prisma.user.update({where:{id:a.id},data:{authVersion:{increment:1}}});
    await expect(ownerServiceCommand(a,form("create",{subject:"Invalid session",category:"OTHER",body:"Test ticket"}))).rejects.toThrow("FORBIDDEN");
    await prisma.saasPlatformSession.delete({where:{id:manager.sessionId}});
    await expect(adminServiceCommand(manager,form("status",{ticketId,status:"OPEN",priority:"NORMAL"}))).rejects.toThrow("FORBIDDEN");
  });
  it("keeps drafts private, supports scoped announcements and archive, validates direct writes",async()=>{
    const [a,b,manager]=await Promise.all([owner(),owner(),admin()]);
    const id=randomUUID();
    await adminServiceCommand(manager,form("announcement",{storeId:a.storeId,title:"Scoped draft",body:"This is a test"},id));
    const visible=(storeId:string)=>prisma.saasAnnouncement.count({where:{id,OR:[{storeId:null},{storeId}],publishedAt:{not:null},archivedAt:null}});
    expect(await visible(a.storeId)).toBe(0);
    await adminServiceCommand(manager,form("publish",{announcementId:id,confirm:"yes"}));
    expect(await visible(a.storeId)).toBe(1);
    expect(await visible(b.storeId)).toBe(0);
    await adminServiceCommand(manager,form("archive",{announcementId:id}));
    expect(await visible(a.storeId)).toBe(0);
    await expect(adminServiceCommand(manager,form("publish",{announcementId:id,confirm:"yes"}))).rejects.toThrow("INVALID_STATE");
  });
  it("disables writes until explicitly configured and renders real aggregate queries",async()=>{
    const a=await owner();process.env.SAAS_SERVICE_DESK_ENABLED="false";
    try{expect(serviceDeskEnabled()).toBe(false);await expect(ownerServiceCommand(a,form("create",{subject:"Disabled feature",category:"OTHER",body:"Test content"}))).rejects.toThrow("SERVICE_DISABLED");}finally{process.env.SAAS_SERVICE_DESK_ENABLED="true";}
    const result=await platformAnalytics(new Date(),30,"catalog",1);
    expect(result.catalog).toBeGreaterThan(0);
    expect(result.queueCount).toBe(result.catalog);
    expect(result.total).toBeGreaterThanOrEqual(result.newStores);
  });
});
