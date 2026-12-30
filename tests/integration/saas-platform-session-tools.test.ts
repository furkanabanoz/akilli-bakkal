import { randomUUID, randomBytes } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
import { prisma } from "@/lib/prisma";
import { PLATFORM_IDENTITY_ISSUER } from "@/lib/saas/admin-auth-crypto";
import { revokeOtherPlatformSessions } from "@/lib/saas/platform-session-tools";
async function admin(active=true){return prisma.saasPlatformAdmin.create({data:{identityIssuer:PLATFORM_IDENTITY_ISSUER,identitySubject:`tools-${randomUUID()}`,active},select:{id:true,identitySubject:true}});}
async function session(adminId:string,expired=false){return prisma.saasPlatformSession.create({data:{adminId,tokenHash:randomBytes(32).toString("hex"),createdAt:new Date(Date.now()-120000),expiresAt:new Date(Date.now()+(expired?-60000:60000))}});}
afterAll(()=>prisma.$disconnect());
describe("PostgreSQL platform session management",()=>{
  it("only revokes own other sessions, preserves current and another admin, records atomic idempotent audit",async()=>{
    const a=await admin(), b=await admin();
    const current=await session(a.id), other=await session(a.id), foreign=await session(b.id);
    const actor={...a,sessionId:current.id},requestId=randomUUID();
    const results=await Promise.all([revokeOtherPlatformSessions(actor,requestId),revokeOtherPlatformSessions(actor,requestId)]);
    expect(results.map(x=>x.closed).sort()).toEqual([0,1]);
    expect(await prisma.saasPlatformSession.findUnique({where:{id:other.id}})).toBeNull();
    expect(await prisma.saasPlatformSession.findUnique({where:{id:current.id}})).not.toBeNull();
    expect(await prisma.saasPlatformSession.findUnique({where:{id:foreign.id}})).not.toBeNull();
    expect(await prisma.saasPlatformAudit.count({where:{requestId,actorId:a.id,action:"PLATFORM_SESSIONS_REVOKED"}})).toBe(1);
    const newlyCreated=await session(a.id);
    expect((await revokeOtherPlatformSessions(actor,requestId)).replayed).toBe(true);
    expect(await prisma.saasPlatformSession.findUnique({where:{id:newlyCreated.id}})).not.toBeNull();
    await expect(revokeOtherPlatformSessions({...b,sessionId:foreign.id},requestId)).rejects.toThrow("REPLAY_CONFLICT");
  });
  it("rejects inactive, expired, missing and cross-account current sessions",async()=>{
    const a=await admin(),b=await admin(false);const current=await session(a.id),expired=await session(a.id,true),inactive=await session(b.id);
    for(const actor of [{...a,sessionId:inactive.id},{...a,sessionId:expired.id},{...b,sessionId:inactive.id},{...a,sessionId:randomUUID()}]){
      await expect(revokeOtherPlatformSessions(actor,randomUUID())).rejects.toThrow("FORBIDDEN");
    }
    expect(await prisma.saasPlatformSession.findUnique({where:{id:current.id}})).not.toBeNull();
  });
});
