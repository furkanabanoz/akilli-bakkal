import "server-only";

import { createHash, createHmac, randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import {
  PLATFORM_IDENTITY_ISSUER, PLATFORM_SESSION_SECONDS,
  checkAdminPassword, decryptTotpSecret, mfaKeyFromEnv, newPlatformSessionToken,
  normalizedAdminSubject, platformOrigin, platformSessionHash, validAdminPassword, verifiedTotpStep,
} from "./admin-auth-crypto";

const COOKIE_PATH = "/platform";
const SECURE_COOKIE = "__Secure-akilli-platform-session";
const LOCAL_COOKIE = "akilli-platform-session-local";
const WINDOW_MS = 15 * 60 * 1000;

export type PlatformAdmin = Readonly<{ id: string; identitySubject: string; sessionId: string }>;

type AdminConfig = { origin: string; key: Buffer; cookie: string; secure: boolean };

function adminConfig(): AdminConfig | null {
  if (process.env.SAAS_PLATFORM_ENABLED !== "true") return null;
  const origin = platformOrigin(process.env.SAAS_PLATFORM_ORIGIN, process.env.NODE_ENV === "production");
  const key = mfaKeyFromEnv(process.env.SAAS_PLATFORM_MFA_KEY);
  if (!origin || !key) return null;
  const secure = origin.startsWith("https:");
  return { origin, key, secure, cookie: secure ? SECURE_COOKIE : LOCAL_COOKIE };
}

export function isPlatformAdminEnabled(): boolean {
  return adminConfig() !== null;
}

function cookieOptions(config: AdminConfig, maxAge: number) {
  return { path: COOKIE_PATH, httpOnly: true, secure: config.secure, sameSite: "strict" as const, maxAge, priority: "high" as const };
}

export async function assertPlatformRequestOrigin(): Promise<void> {
  const config = adminConfig();
  const request = await headers();
  if (!config || request.get("origin") !== config.origin) throw new Error("Platform isteği doğrulanamadı.");
}

function bucketKey(config: AdminConfig, subject: string) {
  return createHmac("sha256", config.key).update(`platform-login-rate:${subject}`).digest("hex");
}

async function consumeLoginLimit(key: string, limit: number, now: Date): Promise<boolean> {
  const cutoff = new Date(now.getTime() - WINDOW_MS);
  const rows = await prisma.$queryRaw<{ attempts: number }[]>`
    INSERT INTO "SaasPlatformAuthThrottle" ("key", "attempts", "windowStart", "updatedAt")
    VALUES (${key}, 1, ${now}, ${now})
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE WHEN "SaasPlatformAuthThrottle"."windowStart" <= ${cutoff} THEN 1
        ELSE LEAST("SaasPlatformAuthThrottle"."attempts" + 1, ${limit + 1}) END,
      "windowStart" = CASE WHEN "SaasPlatformAuthThrottle"."windowStart" <= ${cutoff} THEN ${now}
        ELSE "SaasPlatformAuthThrottle"."windowStart" END,
      "updatedAt" = ${now}
    RETURNING "attempts"`;
  return rows.length === 1 && rows[0].attempts <= limit;
}

export async function getPlatformAdmin(): Promise<PlatformAdmin | null> {
  const config = adminConfig();
  if (!config) return null;
  const tokenHash = platformSessionHash((await cookies()).get(config.cookie)?.value);
  if (!tokenHash) return null;
  const session = await prisma.saasPlatformSession.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      expiresAt: true,
      admin: { select: { id: true, active: true, identityIssuer: true, identitySubject: true } },
    },
  });
  if (!session || session.expiresAt.getTime() <= Date.now() || !session.admin.active || session.admin.identityIssuer !== PLATFORM_IDENTITY_ISSUER) return null;
  return { id: session.admin.id, identitySubject: session.admin.identitySubject, sessionId: session.id };
}

export async function requirePlatformAdmin(): Promise<PlatformAdmin> {
  const admin = await getPlatformAdmin();
  if (!admin) redirect("/platform/login");
  return admin;
}

// Always call from each mutation (not only in the enclosing layout or page).
export async function requirePlatformAdminForMutation(): Promise<PlatformAdmin> {
  await assertPlatformRequestOrigin();
  const admin = await getPlatformAdmin();
  if (!admin) throw new Error("Platform oturumu geçersiz veya süresi dolmuş.");
  return admin;
}

export async function signInPlatformAdmin(input: Readonly<{ subject: unknown; password: unknown; code: unknown }>): Promise<boolean> {
  const config = adminConfig();
  if (!config) return false;
  await assertPlatformRequestOrigin();
  const subject = normalizedAdminSubject(input.subject);
  if (!subject || !validAdminPassword(input.password) || typeof input.code !== "string" || !/^\d{6}$/.test(input.code)) return false;
  const now = new Date();
  // Shared database limits work across instances; global limit is conservative to bound password-derivation work.
  if (!(await consumeLoginLimit(bucketKey(config, "global"), 60, now)) ||
      !(await consumeLoginLimit(bucketKey(config, `identity:${subject}`), 8, now))) return false;

  const account = await prisma.saasPlatformAdmin.findUnique({
    where: { identityIssuer_identitySubject: { identityIssuer: PLATFORM_IDENTITY_ISSUER, identitySubject: subject } },
    select: { id: true, active: true, passwordHash: true, totpSecretCiphertext: true, lastTotpStep: true },
  });
  const passwordValid = await checkAdminPassword(input.password, account?.passwordHash);
  if (!passwordValid || !account?.active || !account.totpSecretCiphertext) return false;
  const step = verifiedTotpStep(decryptTotpSecret(account.totpSecretCiphertext, subject, config.key), input.code, now, account.lastTotpStep);
  if (step === null) return false;

  const cookieStore = await cookies();
  const previous = platformSessionHash(cookieStore.get(config.cookie)?.value);
  const token = newPlatformSessionToken();
  const tokenHash = platformSessionHash(token);
  if (!tokenHash) throw new Error("Platform oturumu oluşturulamadı.");
  const expiresAt = new Date(Date.now() + PLATFORM_SESSION_SECONDS * 1000);
  const committed = await prisma.$transaction(async (tx) => {
    // Conditional UPDATE serializes concurrent MFA submissions and also detects disable/rotation during verification.
    const claimed = await tx.saasPlatformAdmin.updateMany({
      where: {
        id: account.id, active: true, passwordHash: account.passwordHash,
        totpSecretCiphertext: account.totpSecretCiphertext,
        OR: [{ lastTotpStep: null }, { lastTotpStep: { lt: step } }],
      },
      data: { lastTotpStep: step },
    });
    if (claimed.count !== 1) return false;
    await tx.saasPlatformSession.deleteMany({ where: { OR: [{ expiresAt: { lte: now } }, ...(previous ? [{ tokenHash: previous }] : [])] } });
    const session = await tx.saasPlatformSession.create({ data: { tokenHash, adminId: account.id, expiresAt } });
    await tx.saasPlatformAudit.create({ data: {
      actorId: account.id, action: "PLATFORM_SESSION_STARTED", targetType: "PLATFORM_SESSION", targetId: session.id,
      requestId: randomUUID(), requestHash: createHash("sha256").update(`PLATFORM_SESSION_STARTED:${session.id}`).digest("hex"),
    } });
    return true;
  });
  if (!committed) return false;
  // Keep the rate window on success (avoids bypass by repeated valid password submissions).
  cookieStore.set(config.cookie, token, cookieOptions(config, PLATFORM_SESSION_SECONDS));
  // Best-effort expiration cleanup, only after successful login; no security decision relies on cleanup.
  await prisma.saasPlatformAuthThrottle.deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - 24 * 60 * 60 * 1000) } } }).catch(() => undefined);
  return true;
}

export async function signOutPlatformAdmin(): Promise<void> {
  const config = adminConfig();
  if (!config) throw new Error("Platform yönetimi etkin değil.");
  await assertPlatformRequestOrigin();
  const cookieStore = await cookies();
  const tokenHash = platformSessionHash(cookieStore.get(config.cookie)?.value);
  if (tokenHash) await prisma.$transaction(async (tx) => {
    const session = await tx.saasPlatformSession.findUnique({ where: { tokenHash }, select: { id: true, adminId: true } });
    if (!session) return;
    const deleted = await tx.saasPlatformSession.deleteMany({ where: { id: session.id, tokenHash } });
    if (deleted.count !== 1) return;
    await tx.saasPlatformAudit.create({ data: {
      actorId: session.adminId, action: "PLATFORM_SESSION_ENDED", targetType: "PLATFORM_SESSION", targetId: session.id,
      requestId: randomUUID(), requestHash: createHash("sha256").update(`PLATFORM_SESSION_ENDED:${session.id}`).digest("hex"),
    } });
  });
  cookieStore.set(config.cookie, "", cookieOptions(config, 0));
}
