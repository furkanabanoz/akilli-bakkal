import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  origin: "https://platform.example.test" as string | null,
  values: new Map<string, string>(),
  findSession: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(mock.origin ? { origin: mock.origin } : {}),
  cookies: async () => ({ get: (name: string) => mock.values.has(name) ? { value: mock.values.get(name) } : undefined }),
}));
vi.mock("next/navigation", () => ({ redirect: (destination: string): never => { throw new Error(`NEXT_REDIRECT:${destination}`); } }));
vi.mock("@/lib/prisma", () => ({ prisma: { saasPlatformSession: { findUnique: mock.findSession } } }));

import { getPlatformAdmin, requirePlatformAdmin, requirePlatformAdminForMutation } from "@/lib/saas/admin-auth";
import { newPlatformSessionToken, PLATFORM_IDENTITY_ISSUER, platformSessionHash } from "@/lib/saas/admin-auth-crypto";

const PLATFORM_COOKIE = "__Secure-akilli-platform-session";
const ORIGIN = "https://platform.example.test";

beforeEach(() => {
  vi.stubEnv("SAAS_PLATFORM_ENABLED", "true");
  vi.stubEnv("SAAS_PLATFORM_ORIGIN", ORIGIN);
  vi.stubEnv("SAAS_PLATFORM_MFA_KEY", Buffer.alloc(32, 99).toString("base64"));
  mock.origin = ORIGIN;
  mock.values.clear();
  mock.findSession.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

function session(active = true, issuer = PLATFORM_IDENTITY_ISSUER, expired = false) {
  return { id: "session-1", expiresAt: new Date(Date.now() + (expired ? -1000 : 30_000)), admin: { id: "platform-admin", active, identityIssuer: issuer, identitySubject: "synthetic-admin" } };
}

describe("platform admin server guard", () => {
  it("ignores ordinary tenant sessions and fails before database access", async () => {
    mock.values.set("next-auth.session-token", newPlatformSessionToken());
    expect(await getPlatformAdmin()).toBeNull();
    expect(mock.findSession).not.toHaveBeenCalled();
    await expect(requirePlatformAdmin()).rejects.toThrow("NEXT_REDIRECT:/platform/login");
  });
  it("fails closed if the platform feature switch or required encryption key is disabled", async () => {
    mock.values.set(PLATFORM_COOKIE, newPlatformSessionToken());
    vi.stubEnv("SAAS_PLATFORM_ENABLED", "false");
    expect(await getPlatformAdmin()).toBeNull();
    vi.stubEnv("SAAS_PLATFORM_ENABLED", "true");
    vi.stubEnv("SAAS_PLATFORM_MFA_KEY", "invalid");
    expect(await getPlatformAdmin()).toBeNull();
    expect(mock.findSession).not.toHaveBeenCalled();
  });
  it("looks up only the independent hashed platform session; never accepts missing, inactive, expired, or wrong-issuer sessions", async () => {
    const token = newPlatformSessionToken();
    mock.values.set(PLATFORM_COOKIE, token);
    for (const invalid of [null, session(false), session(true, "TENANT_ISSUER"), session(true, PLATFORM_IDENTITY_ISSUER, true)]) {
      mock.findSession.mockResolvedValueOnce(invalid);
      expect(await getPlatformAdmin()).toBeNull();
    }
    expect(mock.findSession.mock.calls[0][0]).toMatchObject({ where: { tokenHash: platformSessionHash(token) } });
    mock.findSession.mockResolvedValueOnce(session());
    expect(await getPlatformAdmin()).toEqual({ id: "platform-admin", identitySubject: "synthetic-admin", sessionId: "session-1" });
  });
  it("requires exact configured origin on every state-changing request before looking up the session", async () => {
    mock.values.set(PLATFORM_COOKIE, newPlatformSessionToken());
    for (const invalid of [null, "null", "http://platform.example.test", "https://platform.example.test.evil.test", "https://other.example.test"]) {
      mock.origin = invalid;
      await expect(requirePlatformAdminForMutation()).rejects.toThrow("Platform isteği doğrulanamadı");
    }
    expect(mock.findSession).not.toHaveBeenCalled();
    mock.origin = ORIGIN;
    mock.findSession.mockResolvedValueOnce(session());
    expect(await requirePlatformAdminForMutation()).toMatchObject({ id: "platform-admin" });
    mock.findSession.mockResolvedValueOnce(null);
    await expect(requirePlatformAdminForMutation()).rejects.toThrow("Platform oturumu geçersiz");
  });
});
