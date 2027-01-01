import "server-only";

import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { getAppUrl } from "@/lib/app-url";
import { consumeRateLimit } from "@/lib/rate-limit";
import { allowPublicRegistrationAction } from "@/lib/public-registration-limit";
import { PLATFORM_IDENTITY_ISSUER } from "./admin-auth-crypto";
import type { PlatformAdmin } from "./admin-auth";

const PREFIX = "owner-invite:v1:";
const CREATED = "OWNER_INVITATION_CREATED";
const TARGET = "PENDING_OWNER";
const TTL = 24 * 60 * 60 * 1000;
const invalid = { success: false, error: "Davet geçersiz, iptal edilmiş veya süresi dolmuş. E-posta adresinizi kontrol edin ya da yeni bir davet isteyin." } as const;
const pending = { role: "OWNER" as const, active: false, emailVerified: false, authVersion: 0 };
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const hashToken = (value: string) => PREFIX + hash(value);
const validEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validRequest = (value: string) => /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);

function accountLink(raw: string, path: "/davet" | "/verify-email") {
  const origin = getAppUrl();
  if (!["https:", "http:"].includes(origin.protocol) || origin.username || origin.password ||
    origin.search || origin.hash || origin.pathname !== "/") throw new Error("INVITE_ORIGIN");
  const url = new URL(path, origin);
  url.hash = new URLSearchParams({ token: raw }).toString();
  return url.toString();
}

async function lockAdmin(tx: Prisma.TransactionClient, actor: PlatformAdmin, requestId: string) {
  if (!validRequest(requestId)) throw new Error("INVALID_REQUEST");
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"saas:request:" + requestId},0))`;
  const admins = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SaasPlatformAdmin" WHERE id=${actor.id} AND active=true AND "identityIssuer"=${PLATFORM_IDENTITY_ISSUER} FOR UPDATE`;
  if (admins.length !== 1) throw new Error("FORBIDDEN");
  const sessions = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SaasPlatformSession" WHERE id=${actor.sessionId} AND "adminId"=${actor.id} AND "expiresAt" > (clock_timestamp() AT TIME ZONE 'UTC') FOR SHARE`;
  if (sessions.length !== 1) throw new Error("FORBIDDEN");
  if (await tx.saasPlatformAudit.findUnique({ where: { requestId }, select: { id: true } })) throw new Error("INVITE_REPLAY");
}

async function audit(tx: Prisma.TransactionClient, actor: PlatformAdmin, requestId: string, action: string, targetId: string) {
  await tx.saasPlatformAudit.create({ data: { actorId: actor.id, requestId, action, targetType: TARGET, targetId,
    requestHash: hash(JSON.stringify([action, targetId, actor.id, requestId])) } });
}

// No existing account may be converted into an invitation, even if it is inactive or unverified.
export async function createOwnerInvitation(actor: PlatformAdmin, input: { storeName: string; name: string; email: string; requestId: string }) {
  const storeName = input.storeName.trim(), name = input.name.trim(), email = input.email.trim().toLowerCase();
  if (storeName.length < 2 || storeName.length > 120 || name.length < 2 || name.length > 100 || !validEmail(email)) throw new Error("INVALID_INPUT");
  const raw = randomBytes(32).toString("hex"), url = accountLink(raw, "/davet");
  // An unknown, random password is never shown to the administrator or recipient.
  const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 12);
  return prisma.$transaction(async tx => {
    await lockAdmin(tx, actor, input.requestId);
    if (await tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } })) throw new Error("EMAIL_EXISTS");
    const store = await tx.store.create({ data: { name: storeName }, select: { id: true } });
    const user = await tx.user.create({ data: { name, email, passwordHash, storeId: store.id, ...pending }, select: { id: true } });
    await tx.emailVerificationToken.create({ data: { token: hashToken(raw), userId: user.id, expiresAt: new Date(Date.now() + TTL) } });
    await audit(tx, actor, input.requestId, CREATED, user.id);
    return { url, email };
  });
}

async function lockPendingOwner(tx: Prisma.TransactionClient, userId: string) {
  const users = await tx.$queryRaw<{ id: string; email: string; storeId: string }[]>`
    SELECT id,email,"storeId" FROM "User" WHERE id=${userId} AND role='OWNER' AND active=false AND "emailVerified"=false AND "authVersion"=0 FOR UPDATE`;
  if (users.length !== 1) return null;
  const marker = await tx.saasPlatformAudit.findFirst({ where: { action: CREATED, targetType: TARGET, targetId: userId }, select: { id: true } });
  return marker ? users[0] : null;
}

/** Reissue and revoke only invitations that have never been activated. Existing
 * account passwords, active sessions and verified accounts are never changed. */
export async function changeOwnerInvitation(actor: PlatformAdmin, input: { userId: string; requestId: string; operation: "reissue" | "revoke" }) {
  if (!input.userId || input.userId.length > 128 || !["reissue", "revoke"].includes(input.operation)) throw new Error("INVALID_INPUT");
  const raw = input.operation === "reissue" ? randomBytes(32).toString("hex") : null;
  const url = raw ? accountLink(raw, "/davet") : null;
  return prisma.$transaction(async tx => {
    await lockAdmin(tx, actor, input.requestId);
    const owner = await lockPendingOwner(tx, input.userId);
    if (!owner) throw new Error("NOT_PENDING");
    await tx.emailVerificationToken.deleteMany({ where: { userId: owner.id, token: { startsWith: PREFIX } } });
    if (raw) await tx.emailVerificationToken.create({ data: { token: hashToken(raw), userId: owner.id, expiresAt: new Date(Date.now() + TTL) } });
    await audit(tx, actor, input.requestId, raw ? "OWNER_INVITATION_REISSUED" : "OWNER_INVITATION_REVOKED", owner.id);
    return { url, email: owner.email };
  });
}

export async function redeemOwnerInvitation(token: unknown, emailInput: unknown, password: unknown) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) ||
      typeof emailInput !== "string" || typeof password !== "string" ||
      password.length < 10 || Buffer.byteLength(password, "utf8") > 72) return invalid;
  const email = emailInput.trim().toLowerCase();
  if (!validEmail(email)) return invalid;
  if (!(await allowPublicRegistrationAction("invite"))) return invalid;
  const tokenHash = hashToken(token);
  const candidate = await prisma.emailVerificationToken.findUnique({
    where: { token: tokenHash },
    select: { expiresAt: true, user: { select: { id: true, email: true, role: true, active: true, emailVerified: true, authVersion: true } } },
  });
  if (!candidate || candidate.expiresAt.getTime() <= Date.now() || candidate.user.email !== email ||
      candidate.user.active || candidate.user.emailVerified || candidate.user.role !== "OWNER" || candidate.user.authVersion !== 0) return invalid;
  const rate = await consumeRateLimit("owner-invitation", candidate.user.id, 8, 15 * 60 * 1000);
  if (!rate.allowed) return invalid;
  const passwordHash = await bcrypt.hash(password, 12);
  const success = await prisma.$transaction(async tx => {
    const owner = await lockPendingOwner(tx, candidate.user.id);
    if (!owner || owner.email !== email) return false;
    const current = await tx.emailVerificationToken.findFirst({
      where: { token: tokenHash, userId: owner.id, expiresAt: { gt: new Date() } }, select: { id: true },
    });
    if (!current) return false;
    await tx.user.update({ where: { id: owner.id }, data: { passwordHash, active: true, emailVerified: true, authVersion: { increment: 1 } } });
    await tx.emailVerificationToken.deleteMany({ where: { userId: owner.id } });
    await tx.passwordResetToken.deleteMany({ where: { userId: owner.id } });
    await tx.auditEvent.create({ data: { storeId: owner.storeId, actorUserId: owner.id, targetUserId: owner.id, action: "OWNER_INVITATION_ACTIVATED" } });
    return true;
  });
  return success ? { success: true as const } : invalid;
}

/** Assisted delivery for an existing incomplete self-registration only.
 * The normal verification endpoint still requires their ORIGINAL password.
 * Never sets a password, verifies an account, creates a store or activates an inactive user. */
export async function issueExistingOwnerVerification(actor: PlatformAdmin, input: { email: string; requestId: string }) {
  const email = input.email.trim().toLowerCase();
  if (!validEmail(email)) throw new Error("INVALID_INPUT");
  const raw = randomBytes(32).toString("hex"), url = accountLink(raw, "/verify-email");
  return prisma.$transaction(async tx => {
    await lockAdmin(tx, actor, input.requestId);
    const owners = await tx.$queryRaw<{ id: string; email: string }[]>`
      SELECT id,email FROM "User" WHERE email=${email} AND role='OWNER' AND active=true
        AND "emailVerified"=false FOR UPDATE`;
    if (owners.length !== 1) throw new Error("NOT_UNVERIFIED_OWNER");
    const owner = owners[0];
    // The inviter workflow is a different identity path; never use this action on its reserved accounts.
    if (await tx.saasPlatformAudit.findFirst({ where: { action: CREATED, targetType: TARGET, targetId: owner.id }, select: { id: true } })) {
      throw new Error("NOT_UNVERIFIED_OWNER");
    }
    const now = new Date();
    await tx.emailVerificationToken.deleteMany({ where: { userId: owner.id, expiresAt: { lte: now } } });
    // Preserve existing delivered links. Bound concurrent valid tokens rather than revoking them.
    if (await tx.emailVerificationToken.count({ where: { userId: owner.id, expiresAt: { gt: now } } }) >= 5) {
      throw new Error("VERIFICATION_LINK_LIMIT");
    }
    await tx.emailVerificationToken.create({ data: { token: hash(raw), userId: owner.id, expiresAt: new Date(now.getTime() + TTL) } });
    const action = "OWNER_ASSISTED_VERIFICATION_ISSUED";
    await tx.saasPlatformAudit.create({ data: { actorId: actor.id, requestId: input.requestId, action, targetType: "UNVERIFIED_OWNER",
      targetId: owner.id, requestHash: hash(JSON.stringify([action, owner.id, actor.id, input.requestId])) } });
    return { url, email: owner.email };
  });
}

// Query pending marked users before pagination; activated/ordinary users cannot crowd out old invitations.
export async function listOwnerInvitations(page: number) {
  const pageSize = 25;
  const offset = (Math.max(1, Math.min(1000, Math.trunc(page) || 1)) - 1) * pageSize;
  const ids = await prisma.$queryRaw<{ id: string }[]>`
    SELECT u.id FROM "User" u
    WHERE u.role='OWNER' AND u.active=false AND u."emailVerified"=false AND u."authVersion"=0
      AND EXISTS (SELECT 1 FROM "SaasPlatformAudit" a WHERE a."targetId"=u.id AND a."targetType"=${TARGET} AND a.action=${CREATED})
    ORDER BY u."createdAt" DESC, u.id DESC LIMIT ${pageSize + 1} OFFSET ${offset}`;
  const users = await prisma.user.findMany({
    where: { id: { in: ids.slice(0, pageSize).map(i => i.id) }, ...pending },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, name: true, email: true, createdAt: true, store: { select: { name: true } },
      emailVerificationTokens: { where: { token: { startsWith: PREFIX } }, orderBy: { expiresAt: "desc" }, take: 1, select: { expiresAt: true } } },
  });
  return { more: ids.length > pageSize, users: users.map(({ emailVerificationTokens, ...user }) => ({ ...user, expiresAt: emailVerificationTokens[0]?.expiresAt ?? null })) };
}
