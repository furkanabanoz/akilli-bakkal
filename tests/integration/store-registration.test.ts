import { randomUUID, createHash } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ send: vi.fn<(email: string, url: string) => Promise<void>>() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/mail", () => ({ sendEmailVerificationEmail: mail.send }));

import { prisma } from "@/lib/prisma";
import { registerStore, resendVerificationEmail, verifyEmail } from "@/app/register/actions";
import { authenticateCredentials } from "@/lib/auth-credentials";
import { readTenantAccess } from "@/lib/saas/tenant-access";
import { accountEmailAvailabilityError } from "@/lib/account-email-readiness";

const input = () => {
  const suffix = randomUUID();
  return { storeName: "Registration " + suffix, name: "Fixture Owner", email: suffix + "@registration.invalid", password: "Synthetic-only-" + suffix };
};
const tokenFromUrl = (url: string) => {
  const parsed = new URL(url);
  expect(parsed.origin).toBe("https://example.invalid");
  expect(parsed.pathname).toBe("/verify-email");
  expect(parsed.search).toBe("");
  const value = new URLSearchParams(parsed.hash.slice(1)).get("token");
  expect(value).toMatch(/^[a-f0-9]{64}$/);
  return value!;
};

beforeEach(() => {
  vi.stubEnv("APP_URL", "https://example.invalid");
  vi.stubEnv("RESEND_API_KEY", "re_test_invalid_never_deliver");
  vi.stubEnv("EMAIL_FROM", "Akıllı Bakkal <fixture@example.invalid>");
  vi.stubEnv("SAAS_BILLING_ENABLED", "false");
  vi.stubEnv("SAAS_ENFORCE_SUBSCRIPTIONS", "false");
  mail.send.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("Store registration PostgreSQL integration, mocked email delivery", () => {
  it("refuses unconfigured or sandbox-only mail before creating stores, users or tokens", async () => {
    const values = input();
    for (const [key, value] of [["APP_URL", ""], ["EMAIL_FROM", ""], ["RESEND_API_KEY", ""], ["EMAIL_FROM", "onboarding@resend.dev"]] as const) {
      const old = process.env[key];
      vi.stubEnv(key, value);
      expect(accountEmailAvailabilityError()).not.toBeNull();
      expect(await registerStore(values)).toMatchObject({ success: false });
      expect(await resendVerificationEmail(values.email)).toMatchObject({ success: false });
      expect(await prisma.store.count({ where: { name: values.storeName } })).toBe(0);
      expect(await prisma.user.count({ where: { email: values.email } })).toBe(0);
      expect(mail.send).not.toHaveBeenCalled();
      vi.stubEnv(key, old);
    }
  });

  it("creates distinct stores, verifies a single-use token, and permits only verified login", async () => {
    const first = input(), second = input();
    expect(await registerStore(first)).toMatchObject({ success: true });
    expect(await registerStore(second)).toMatchObject({ success: true });
    const owner1 = await prisma.user.findUniqueOrThrow({ where: { email: first.email } });
    const owner2 = await prisma.user.findUniqueOrThrow({ where: { email: second.email } });
    expect(owner1.storeId).not.toBe(owner2.storeId);
    expect(owner1).toMatchObject({ role: "OWNER", active: true, emailVerified: false });
    expect(owner1.passwordHash).not.toBe(first.password);
    expect(await authenticateCredentials(first)).toBeNull();
    const token = tokenFromUrl(mail.send.mock.calls[0][1]);
    expect(await prisma.emailVerificationToken.findUnique({ where: { token: createHash("sha256").update(token).digest("hex") } })).toMatchObject({ userId: owner1.id });
    expect(await prisma.emailVerificationToken.findUnique({ where: { token } })).toBeNull();
    expect(await verifyEmail(token, "Incorrect-password-123")).toMatchObject({ success: false });
    expect(await verifyEmail(token, first.password)).toEqual({ success: true });
    expect(await verifyEmail(token, first.password)).toMatchObject({ success: false });
    expect(await authenticateCredentials(first)).toMatchObject({ id: owner1.id, storeId: owner1.storeId, role: "OWNER" });
    expect(await authenticateCredentials(second)).toBeNull();
    expect(await readTenantAccess(owner1.storeId)).toMatchObject({ mode: "FULL" });
    // A repeated registration must not create an additional store or reveal account existence.
    const duplicate = await registerStore({ ...first, storeName: first.storeName + " duplicate" });
    expect(duplicate).toMatchObject({ success: true });
    expect(await prisma.store.count({ where: { name: first.storeName + " duplicate" } })).toBe(0);
    expect(mail.send).toHaveBeenCalledTimes(2);
  });

  it("recovers an unverified account after delivery failure; activation consumes all links", async () => {
    const values = input();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mail.send.mockRejectedValueOnce(new Error("provider unavailable"));
    const registered = await registerStore(values);
    expect(registered).toMatchObject({ success: true });
    const oldToken = tokenFromUrl(mail.send.mock.calls[0][1]);
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: values.email } });
    expect(owner.emailVerified).toBe(false);
    expect(await authenticateCredentials(values)).toBeNull();
    expect(await resendVerificationEmail(values.email)).toMatchObject({ success: true });
    const newToken = tokenFromUrl(mail.send.mock.calls[1][1]);
    expect(newToken).not.toBe(oldToken);
    // A resend must not revoke a previously delivered link. Two simultaneous
    // valid activations have exactly one winner and consume both tokens.
    const attempts = await Promise.all([verifyEmail(oldToken, values.password), verifyEmail(newToken, values.password)]);
    expect(attempts.filter(result => result.success)).toHaveLength(1);
    expect(await verifyEmail(oldToken, values.password)).toMatchObject({ success: false });
    expect(await verifyEmail(newToken, values.password)).toMatchObject({ success: false });
    expect(await authenticateCredentials(values)).toMatchObject({ id: owner.id });
    expect(await prisma.store.count({ where: { name: values.storeName } })).toBe(1);
  });
});
