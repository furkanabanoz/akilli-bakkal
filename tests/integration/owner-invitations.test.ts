import { randomUUID, randomBytes, createHash } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/mail", () => ({ sendEmailVerificationEmail: vi.fn(), sendPasswordResetEmail: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { PLATFORM_IDENTITY_ISSUER } from "@/lib/saas/admin-auth-crypto";
import { createOwnerInvitation, changeOwnerInvitation, redeemOwnerInvitation, listOwnerInvitations, issueExistingOwnerVerification } from "@/lib/saas/owner-invitations";
import { authenticateCredentials } from "@/lib/auth-credentials";
import { registerStore, resendVerificationEmail, verifyEmail } from "@/app/register/actions";
import { requestPasswordReset } from "@/app/forgot-password/actions";
import { resetPassword } from "@/app/reset-password/actions";
import { readTenantAccess } from "@/lib/saas/tenant-access";

async function admin(active = true, expired = false) {
  const a = await prisma.saasPlatformAdmin.create({ data: { identityIssuer: PLATFORM_IDENTITY_ISSUER, identitySubject: "invite-" + randomUUID(), active }, select: { id: true, identitySubject: true } });
  const session = await prisma.saasPlatformSession.create({ data: { adminId: a.id, tokenHash: randomBytes(32).toString("hex"), createdAt: new Date(Date.now() - 120_000), expiresAt: new Date(Date.now() + (expired ? -60_000 : 600_000)) } });
  return { ...a, sessionId: session.id };
}
const input = () => ({ storeName: "Invitation " + randomUUID(), name: "Fixture Owner", email: randomUUID() + "@invite.invalid", requestId: randomUUID() });
const password = () => "Synthetic-" + randomUUID();
function rawToken(url: string) {
  const parsed = new URL(url);
  expect(parsed.origin).toBe("https://example.invalid");
  expect(parsed.pathname).toBe("/davet");
  expect(parsed.search).toBe("");
  const raw = new URLSearchParams(parsed.hash.slice(1)).get("token")!;
  expect(raw).toMatch(/^[a-f0-9]{64}$/);
  return raw;
}
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

beforeEach(() => {
  vi.stubEnv("APP_URL", "https://example.invalid");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("EMAIL_FROM", "");
  vi.stubEnv("SAAS_BILLING_ENABLED", "false");
  vi.stubEnv("SAAS_ENFORCE_SUBSCRIPTIONS", "false");
  vi.stubEnv("VERCEL", "");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => prisma.$disconnect());

describe("PostgreSQL manually delivered owner invitations", () => {
  it("creates an inactive isolated owner, activates only the intended email once, never stores raw token or creates subscriptions", async () => {
    const actor = await admin(), first = input(), second = input();
    const one = await createOwnerInvitation(actor, first), two = await createOwnerInvitation(actor, second);
    const raw = rawToken(one.url), secondRaw = rawToken(two.url), pass = password();
    const account = await prisma.user.findUniqueOrThrow({ where: { email: first.email } });
    const other = await prisma.user.findUniqueOrThrow({ where: { email: second.email } });
    expect(account).toMatchObject({ role: "OWNER", active: false, emailVerified: false, authVersion: 0 });
    expect(account.storeId).not.toEqual(other.storeId);
    expect(await prisma.emailVerificationToken.findUnique({ where: { token: "owner-invite:v1:" + tokenHash(raw) } })).toMatchObject({ userId: account.id });
    expect(await prisma.emailVerificationToken.findUnique({ where: { token: raw } })).toBeNull();
    expect(await authenticateCredentials({ email: first.email, password: pass })).toBeNull();
    expect(await redeemOwnerInvitation(raw, second.email, pass)).toMatchObject({ success: false });
    expect(await redeemOwnerInvitation(secondRaw, first.email, pass)).toMatchObject({ success: false });
    expect(await redeemOwnerInvitation(raw, first.email, "é".repeat(40))).toMatchObject({ success: false });
    expect(await verifyEmail(raw, pass)).toMatchObject({ success: false });
    const results = await Promise.all([redeemOwnerInvitation(raw, " " + first.email.toUpperCase() + " ", pass), redeemOwnerInvitation(raw, first.email, pass)]);
    expect(results.filter(r => r.success)).toHaveLength(1);
    expect(await prisma.user.findUnique({ where: { id: account.id } })).toMatchObject({ active: true, emailVerified: true, authVersion: 1 });
    expect(await authenticateCredentials({ email: first.email, password: pass })).toMatchObject({ storeId: account.storeId, role: "OWNER" });
    expect(await authenticateCredentials({ email: second.email, password: pass })).toBeNull();
    expect(await prisma.emailVerificationToken.count({ where: { userId: account.id } })).toBe(0);
    expect(await prisma.auditEvent.count({ where: { storeId: account.storeId, action: "OWNER_INVITATION_ACTIVATED" } })).toBe(1);
    expect(await prisma.saasSubscription.count({ where: { storeId: account.storeId } })).toBe(0);
    expect(await readTenantAccess(account.storeId)).toMatchObject({ mode: "FULL" });
    await expect(changeOwnerInvitation(actor, { userId: account.id, operation: "reissue", requestId: randomUUID() })).rejects.toThrow("NOT_PENDING");
    expect(await prisma.user.findUnique({ where: { id: other.id } })).toMatchObject({ active: false, emailVerified: false, authVersion: 0 });
  });

  it("requires live independent admin session, rejects replay and existing email without mutation", async () => {
    const a = await admin(), bad = await admin(false), expired = await admin(true, true), values = input();
    for (const actor of [bad, expired, { ...a, sessionId: bad.sessionId }]) {
      await expect(createOwnerInvitation(actor, values)).rejects.toThrow("FORBIDDEN");
    }
    expect(await prisma.user.count({ where: { email: values.email } })).toBe(0);
    await createOwnerInvitation(a, values);
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: values.email } });
    await expect(createOwnerInvitation(a, values)).rejects.toThrow("INVITE_REPLAY");
    await expect(createOwnerInvitation(a, { ...values, requestId: randomUUID() })).rejects.toThrow("EMAIL_EXISTS");
    expect(await prisma.store.count({ where: { name: values.storeName } })).toBe(1);
    expect(await prisma.saasPlatformAudit.count({ where: { action: "OWNER_INVITATION_CREATED", targetId: owner.id } })).toBe(1);
    expect(await prisma.emailVerificationToken.count({ where: { userId: owner.id } })).toBe(1);
  });

  it("reserves the pending email, blocks ordinary register/resend/reset and never converts an ordinary account", async () => {
    const a = await admin(), values = input(), pass = password(), raw = rawToken((await createOwnerInvitation(a, values)).url);
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: values.email } });
    // With an otherwise valid mail configuration, pending invitations are still inaccessible to ordinary flows.
    vi.stubEnv("RESEND_API_KEY", "re_fixture_invalid_never_deliver");
    vi.stubEnv("EMAIL_FROM", "fixture@example.invalid");
    expect(await registerStore({ ...values, password: pass })).toMatchObject({ success: true });
    expect(await resendVerificationEmail(values.email)).toMatchObject({ success: true });
    expect(await requestPasswordReset(values.email)).toMatchObject({ success: true });
    expect(await prisma.emailVerificationToken.count({ where: { userId: owner.id } })).toBe(1);
    expect(await prisma.passwordResetToken.count({ where: { userId: owner.id } })).toBe(0);
    const reset = randomBytes(32).toString("hex");
    await prisma.passwordResetToken.create({ data: { token: tokenHash(reset), userId: owner.id, expiresAt: new Date(Date.now() + 60000) } });
    expect(await resetPassword(reset, pass)).toMatchObject({ success: false });
    expect(await prisma.user.findUnique({ where: { id: owner.id } })).toMatchObject({ active: false, authVersion: 0, passwordHash: owner.passwordHash });
    expect(await redeemOwnerInvitation(raw, values.email, pass)).toMatchObject({ success: true });
    expect(await prisma.passwordResetToken.count({ where: { userId: owner.id } })).toBe(0);
    expect(await resetPassword(reset, password())).toMatchObject({ success: false });
    const regular = input();
    const store = await prisma.store.create({ data: { name: regular.storeName } });
    const user = await prisma.user.create({ data: { name: regular.name, email: regular.email, storeId: store.id, role: "OWNER", active: false, emailVerified: false, passwordHash: "not-a-real-password" } });
    const fake = randomBytes(32).toString("hex");
    await prisma.emailVerificationToken.create({ data: { token: "owner-invite:v1:" + tokenHash(fake), userId: user.id, expiresAt: new Date(Date.now() + 60000) } });
    expect(await redeemOwnerInvitation(fake, regular.email, pass)).toMatchObject({ success: false });
    await expect(changeOwnerInvitation(a, { userId: user.id, operation: "reissue", requestId: randomUUID() })).rejects.toThrow("NOT_PENDING");
    await expect(createOwnerInvitation(a, regular)).rejects.toThrow("EMAIL_EXISTS");
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toMatchObject({ active: false, emailVerified: false, authVersion: 0 });
  });

  it("expires and revokes links, reissues only marked owners, and serializes concurrent activation with revocation", async () => {
    const a = await admin(), values = input(), pass = password(), first = rawToken((await createOwnerInvitation(a, values)).url);
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: values.email } });
    await prisma.emailVerificationToken.updateMany({ where: { userId: owner.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await redeemOwnerInvitation(first, values.email, pass)).toMatchObject({ success: false });
    const issue = { userId: owner.id, operation: "reissue" as const, requestId: randomUUID() };
    const second = rawToken((await changeOwnerInvitation(a, issue)).url!);
    await expect(changeOwnerInvitation(a, issue)).rejects.toThrow("INVITE_REPLAY");
    expect(await redeemOwnerInvitation(first, values.email, pass)).toMatchObject({ success: false });
    const listed = (await listOwnerInvitations(1)).users.find(u => u.id === owner.id);
    expect(listed).toMatchObject({ email: values.email });
    expect(JSON.stringify(listed)).not.toContain(tokenHash(second));
    const revoke = { userId: owner.id, operation: "revoke" as const, requestId: randomUUID() };
    await changeOwnerInvitation(a, revoke);
    expect(await redeemOwnerInvitation(second, values.email, pass)).toMatchObject({ success: false });
    const third = rawToken((await changeOwnerInvitation(a, { ...issue, requestId: randomUUID() })).url!);
    const [claim, revocation] = await Promise.allSettled([redeemOwnerInvitation(third, values.email, pass), changeOwnerInvitation(a, { ...revoke, requestId: randomUUID() })]);
    expect(claim.status).toBe("fulfilled");
    const activated = claim.status === "fulfilled" && claim.value.success;
    expect(revocation.status).toBe(activated ? "rejected" : "fulfilled");
    expect(await prisma.emailVerificationToken.count({ where: { userId: owner.id } })).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: owner.id } })).toMatchObject({ active: activated, emailVerified: activated, authVersion: activated ? 1 : 0 });
    expect(await redeemOwnerInvitation(third, values.email, pass)).toMatchObject({ success: false });
  });

  it("assists an existing unverified owner without creating a store or replacing their original password", async () => {
    const operator = await admin(), values = input(), pass = password();
    vi.stubEnv("RESEND_API_KEY", "re_fixture_invalid_never_deliver");
    vi.stubEnv("EMAIL_FROM", "fixture@example.invalid");
    expect(await registerStore({ ...values, password: pass })).toMatchObject({ success: true });
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: values.email } });
    const original = await prisma.emailVerificationToken.findFirstOrThrow({ where: { userId: owner.id } });
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "");
    const request = { email: " " + values.email.toUpperCase() + " ", requestId: randomUUID() };
    const link = await issueExistingOwnerVerification(operator, request);
    const url = new URL(link.url);
    expect(url.origin).toBe("https://example.invalid");
    expect(url.pathname).toBe("/verify-email");
    expect(url.search).toBe("");
    const token = new URLSearchParams(url.hash.slice(1)).get("token")!;
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(await prisma.emailVerificationToken.findUnique({ where: { token: tokenHash(token) } })).toMatchObject({ userId: owner.id });
    expect(await prisma.emailVerificationToken.findUnique({ where: { id: original.id } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: owner.id } })).toMatchObject({ active: true, emailVerified: false, authVersion: 0, passwordHash: owner.passwordHash, storeId: owner.storeId });
    await expect(issueExistingOwnerVerification(operator, request)).rejects.toThrow("INVITE_REPLAY");
    const expired = await admin(true, true);
    await expect(issueExistingOwnerVerification(expired, { ...request, requestId: randomUUID() })).rejects.toThrow("FORBIDDEN");
    for (let n = 0; n < 3; n++) await issueExistingOwnerVerification(operator, { ...request, requestId: randomUUID() });
    await expect(issueExistingOwnerVerification(operator, { ...request, requestId: randomUUID() })).rejects.toThrow("VERIFICATION_LINK_LIMIT");
    expect(await prisma.emailVerificationToken.count({ where: { userId: owner.id } })).toBe(5);
    const invited = input();
    await createOwnerInvitation(operator, invited);
    await expect(issueExistingOwnerVerification(operator, { email: invited.email, requestId: randomUUID() })).rejects.toThrow("NOT_UNVERIFIED_OWNER");
    expect(await redeemOwnerInvitation(token, values.email, pass)).toMatchObject({ success: false });
    expect(await verifyEmail(token, "Wrong-password-123")).toMatchObject({ success: false });
    expect(await verifyEmail(token, pass)).toMatchObject({ success: true });
    expect(await prisma.emailVerificationToken.count({ where: { userId: owner.id } })).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: owner.id } })).toMatchObject({ active: true, emailVerified: true, authVersion: 1, passwordHash: owner.passwordHash, storeId: owner.storeId });
    expect(await prisma.store.count({ where: { name: values.storeName } })).toBe(1);
    expect(await authenticateCredentials({ email: values.email, password: pass })).toMatchObject({ storeId: owner.storeId });
    await expect(issueExistingOwnerVerification(operator, { ...request, requestId: randomUUID() })).rejects.toThrow("NOT_UNVERIFIED_OWNER");
    expect(await prisma.saasPlatformAudit.count({ where: { action: "OWNER_ASSISTED_VERIFICATION_ISSUED", targetId: owner.id } })).toBe(4);
  });
});
