import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { PLATFORM_IDENTITY_ISSUER } from "./admin-auth-crypto";
import type { PlatformAdmin } from "./admin-auth";

/** Only the caller's other sessions can be closed. Recheck the actor and
 * current session under locks, and record the idempotent operation atomically. */
export async function revokeOtherPlatformSessions(actor: PlatformAdmin, requestId: string) {
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(requestId)) throw new Error("INVALID_REQUEST");
  const action = "PLATFORM_SESSIONS_REVOKED";
  const requestHash = createHash("sha256").update(`${action}:${actor.id}:${actor.sessionId}`).digest("hex");
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`saas:request:${requestId}`},0))`;
    // Exclusive actor lock serializes competing session closures, login and rotation.
    const admins = await tx.$queryRaw<{id:string}[]>`SELECT id FROM "SaasPlatformAdmin" WHERE id=${actor.id} AND active=true AND "identityIssuer"=${PLATFORM_IDENTITY_ISSUER} FOR UPDATE`;
    if (admins.length!==1) throw new Error("FORBIDDEN");
    const sessions = await tx.$queryRaw<{id:string}[]>`SELECT id FROM "SaasPlatformSession" WHERE id=${actor.sessionId} AND "adminId"=${actor.id} AND "expiresAt" > (clock_timestamp() AT TIME ZONE 'UTC') FOR SHARE`;
    if (sessions.length!==1) throw new Error("FORBIDDEN");
    const prior=await tx.saasPlatformAudit.findUnique({where:{requestId},select:{actorId:true,action:true,requestHash:true,targetId:true}});
    if(prior) {
      if(prior.actorId!==actor.id || prior.action!==action || prior.requestHash!==requestHash || prior.targetId!==actor.id) throw new Error("REPLAY_CONFLICT");
      return { replayed:true, closed:0 };
    }
    const deleted=await tx.saasPlatformSession.deleteMany({where:{adminId:actor.id,id:{not:actor.sessionId}}});
    await tx.saasPlatformAudit.create({data:{actorId:actor.id,action,targetType:"PLATFORM_ADMIN",targetId:actor.id,requestId,requestHash}});
    return {replayed:false,closed:deleted.count};
  },{maxWait:10000,timeout:20000});
}
