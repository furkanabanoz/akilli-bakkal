import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  origin: "https://platform.example.test" as string | null,
  values: new Map<string, string>(),
  options: new Map<string, unknown>(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(mock.origin ? { origin: mock.origin } : {}),
  cookies: async () => ({
    get: (name: string) => mock.values.has(name) ? { value: mock.values.get(name) } : undefined,
    set: (name: string, value: string, options: { maxAge?: number }) => {
      mock.options.set(name, options);
      if (options.maxAge === 0) mock.values.delete(name);
      else mock.values.set(name, value);
    },
  }),
}));
vi.mock("next/navigation", () => ({ redirect: (destination: string): never => { throw new Error(`NEXT_REDIRECT:${destination}`); } }));

import { prisma } from "@/lib/prisma";
import { encryptTotpSecret, hashAdminPassword, PLATFORM_IDENTITY_ISSUER, platformSessionHash } from "@/lib/saas/admin-auth-crypto";
import { getPlatformAdmin, isPlatformAdminEnabled, requirePlatformAdmin, requirePlatformAdminForMutation, signInPlatformAdmin, signOutPlatformAdmin } from "@/lib/saas/admin-auth";

const KEY = randomBytes(32);
const ORIGIN = "https://platform.example.test";
const COOKIE = "__Secure-akilli-platform-session";
const PASSWORD = "Synthetic integration password 8197!";
const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const TEST_BYTES = Buffer.from("12345678901234567890");

function currentCode(): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hmac = createHmac("sha1", TEST_BYTES).update(counter).digest();
  return ((hmac.readUInt32BE(hmac[19] & 15) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

let passwordHash: string;
async function makeAccount(active = true) {
  const subject = `auth-test-${randomUUID()}`;
  return prisma.saasPlatformAdmin.create({ data: {
    identityIssuer: PLATFORM_IDENTITY_ISSUER, identitySubject: subject, active, passwordHash,
    totpSecretCiphertext: encryptTotpSecret(SECRET, subject, KEY),
  }, select: { id: true, identitySubject: true } });
}

beforeAll(async () => { passwordHash = await hashAdminPassword(PASSWORD); });
beforeEach(() => {
  vi.stubEnv("SAAS_PLATFORM_ENABLED", "true");
  vi.stubEnv("SAAS_PLATFORM_ORIGIN", ORIGIN);
  vi.stubEnv("SAAS_PLATFORM_MFA_KEY", KEY.toString("base64"));
  mock.origin = ORIGIN;
  mock.values.clear();
  mock.options.clear();
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => prisma.$disconnect());

describe("PostgreSQL platform administrator authentication", () => {
  it("fails closed when disabled or when platform config is malformed, and ignores tenant sessions", async () => {
    mock.values.set("next-auth.session-token", "mock-tenant-token");
    expect(await getPlatformAdmin()).toBeNull();
    await expect(requirePlatformAdmin()).rejects.toThrow("NEXT_REDIRECT:/platform/login");
    vi.stubEnv("SAAS_PLATFORM_ENABLED", "false");
    expect(isPlatformAdminEnabled()).toBe(false);
    expect(await signInPlatformAdmin({ subject: "any-admin", password: PASSWORD, code: currentCode() })).toBe(false);
    vi.stubEnv("SAAS_PLATFORM_ENABLED", "true");
    vi.stubEnv("SAAS_PLATFORM_MFA_KEY", "invalid");
    expect(isPlatformAdminEnabled()).toBe(false);
    expect(await getPlatformAdmin()).toBeNull();
  });
  it("rejects cross-origin login and inactive identities", async () => {
    const account = await makeAccount(false);
    mock.origin = "https://other.example.test";
    await expect(signInPlatformAdmin({ subject: account.identitySubject, password: PASSWORD, code: currentCode() })).rejects.toThrow("Platform isteği doğrulanamadı");
    mock.origin = ORIGIN;
    expect(await signInPlatformAdmin({ subject: account.identitySubject, password: PASSWORD, code: currentCode() })).toBe(false);
    expect(await prisma.saasPlatformSession.count({ where: { adminId: account.id } })).toBe(0);
  });
  it("atomically claims a TOTP step once under concurrent login; rechecks origin and revokes on logout", async () => {
    const account = await makeAccount();
    const input = { subject: account.identitySubject, password: PASSWORD, code: currentCode() };
    const attempts = await Promise.all([signInPlatformAdmin(input), signInPlatformAdmin(input)]);
    expect(attempts.filter(Boolean)).toHaveLength(1);
    const sessions = await prisma.saasPlatformSession.findMany({ where: { adminId: account.id } });
    expect(sessions).toHaveLength(1);
    const token = mock.values.get(COOKIE)!;
    expect(sessions[0].tokenHash).toBe(platformSessionHash(token));
    expect(sessions[0].tokenHash).not.toBe(token);
    expect(mock.options.get(COOKIE)).toMatchObject({ httpOnly: true, secure: true, sameSite: "strict", path: "/platform", maxAge: 1800 });
    expect(await getPlatformAdmin()).toMatchObject({ id: account.id, sessionId: sessions[0].id });
    expect(await prisma.saasPlatformAudit.count({ where: { actorId: account.id, action: "PLATFORM_SESSION_STARTED" } })).toBe(1);
    expect(await signInPlatformAdmin(input)).toBe(false);
    mock.origin = null;
    await expect(requirePlatformAdminForMutation()).rejects.toThrow("Platform isteği doğrulanamadı");
    await expect(signOutPlatformAdmin()).rejects.toThrow("Platform isteği doğrulanamadı");
    mock.origin = ORIGIN;
    expect(await requirePlatformAdminForMutation()).toMatchObject({ id: account.id });
    await signOutPlatformAdmin();
    expect(await prisma.saasPlatformSession.count({ where: { adminId: account.id } })).toBe(0);
    expect(await prisma.saasPlatformAudit.count({ where: { actorId: account.id, action: "PLATFORM_SESSION_ENDED" } })).toBe(1);
    mock.values.set(COOKIE, token);
    expect(await getPlatformAdmin()).toBeNull();
  });
  it("recognizes membership revocation immediately and refuses expired sessions", async () => {
    const account = await makeAccount();
    expect(await signInPlatformAdmin({ subject: account.identitySubject, password: PASSWORD, code: currentCode() })).toBe(true);
    await prisma.saasPlatformAdmin.update({ where: { id: account.id }, data: { active: false } });
    expect(await getPlatformAdmin()).toBeNull();
    await prisma.saasPlatformAdmin.update({ where: { id: account.id }, data: { active: true } });
    const now = Date.now();
    await prisma.saasPlatformSession.updateMany({ where: { adminId: account.id }, data: { createdAt: new Date(now - 60_000), expiresAt: new Date(now - 1000) } });
    expect(await getPlatformAdmin()).toBeNull();
    await expect(requirePlatformAdminForMutation()).rejects.toThrow("Platform oturumu geçersiz");
  });
  it("limits attempted sign-ins per identity without granting access to the ninth valid submission", async () => {
    const account = await makeAccount();
    const invalid = { subject: account.identitySubject, password: "Synthetic incorrect password !1", code: currentCode() };
    for (let i = 0; i < 8; i++) expect(await signInPlatformAdmin(invalid)).toBe(false);
    expect(await signInPlatformAdmin({ subject: account.identitySubject, password: PASSWORD, code: currentCode() })).toBe(false);
    expect(await prisma.saasPlatformSession.count({ where: { adminId: account.id } })).toBe(0);
  });
});
