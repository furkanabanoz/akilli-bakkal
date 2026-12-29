import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { prisma } from "@/lib/prisma";
import {
  createPlan, createPrice, setPlanEnabled, enrollTrial, recordBankPayment, reverseBankPayment, setSubscriptionState,
  type BankPaymentInput, type BillingActor,
} from "@/lib/saas/billing";

const entitlements = { maxUsers: 5, maxProducts: 20_000, modules: ["POS", "INVENTORY", "CASH", "REPORTS"] };
const key = () => randomUUID();
const issuer = "LOCAL_PLATFORM_V1";
async function createActor(active = true, identityIssuer = issuer): Promise<BillingActor> {
  const admin = await prisma.saasPlatformAdmin.create({ data: { identityIssuer, identitySubject: key(), active } });
  const session = await prisma.saasPlatformSession.create({ data: { adminId: admin.id, tokenHash: randomBytes(32).toString("hex"), expiresAt: new Date(Date.now() + 60 * 60_000) } });
  return { id: admin.id, sessionId: session.id };
}
async function fixture() {
  const admin = await createActor();
  const store = await prisma.store.create({ data: { name: `SaaS test ${key()}` } });
  const otherStore = await prisma.store.create({ data: { name: `Unenrolled ${key()}` } });
  const plan = await createPlan(admin, { requestId: key(), code: `P-${key()}`, name: "Pilot paket" });
  const price = await createPrice(admin, { requestId: key(), planId: plan.id, interval: "MONTH", amountMinor: 129_900, entitlements });
  await setPlanEnabled(admin, { requestId: key(), planId: plan.id, enabled: true });
  const sub = await enrollTrial(admin, { requestId: key(), storeId: store.id, priceId: price.id, trialDays: 14 });
  const paymentInput = (overrides: Partial<BankPaymentInput> = {}): BankPaymentInput => ({
    requestId: key(), subscriptionId: sub.id, priceId: price.id, amountMinor: price.amountMinor,
    bankAccount: "TR_TEST_ACCOUNT", bankReference: key(), receivedAt: new Date(Date.now() - 1_000), graceDays: 7, ...overrides,
  });
  return { admin, store, otherStore, plan, price, sub, paymentInput };
}
beforeEach(() => vi.stubEnv("SAAS_BILLING_ENABLED", "true"));
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await prisma.$disconnect(); });

describe("SaaS billing PostgreSQL integration", () => {
  it("free mode blocks all new paid enrollment, plan publication and bank charges while allowing correction of historical payments", async () => {
    const f = await fixture();
    const previousPayment = await recordBankPayment(f.admin, f.paymentInput());
    vi.stubEnv("SAAS_BILLING_ENABLED", "false");
    await expect(setPlanEnabled(f.admin, { requestId: key(), planId: f.plan.id, enabled: true })).rejects.toMatchObject({ code: "BILLING_DISABLED" });
    await expect(enrollTrial(f.admin, { requestId: key(), storeId: f.otherStore.id, priceId: f.price.id, trialDays: 14 })).rejects.toMatchObject({ code: "BILLING_DISABLED" });
    await expect(recordBankPayment(f.admin, f.paymentInput())).rejects.toMatchObject({ code: "BILLING_DISABLED" });
    expect(await prisma.saasPayment.count({ where: { subscriptionId: f.sub.id } })).toBe(1);
    expect(await prisma.saasSubscription.findUnique({ where: { storeId: f.otherStore.id } })).toBeNull();
    await expect(reverseBankPayment(f.admin, { requestId: key(), paymentId: previousPayment.id, reason: "Historical correction in free mode" })).resolves.toMatchObject({ paymentId: previousPayment.id });
  });

  it("requires active platform membership, creates immutable published price versions, and enrolls only the explicit store once", async () => {
    const f = await fixture();
    const disabled = await createActor(false);
    const otherIssuer = await createActor(true, "other-issuer");
    const wrongSession = await createActor();
    const revoked = await createActor();
    const expired = await createActor();
    await prisma.saasPlatformSession.delete({ where: { id: revoked.sessionId } });
    await prisma.saasPlatformSession.update({ where: { id: expired.sessionId }, data: { createdAt: new Date(Date.now() - 7_200_000), expiresAt: new Date(Date.now() - 3_600_000) } });
    const tenantOwner = await prisma.user.create({ data: { storeId: f.store.id, name: "Tenant owner", email: `${key()}@example.invalid`, passwordHash: "test-only", role: "OWNER" } });
    for (const actor of [{ id: tenantOwner.id, sessionId: f.admin.sessionId }, disabled, otherIssuer, revoked, expired, { id: f.admin.id, sessionId: wrongSession.sessionId }]) {
      await expect(createPlan(actor, { requestId: key(), code: `P-${key()}`, name: "Yasak paket" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    const input = { requestId: key(), planId: f.plan.id, interval: "MONTH" as const, amountMinor: 139_900, entitlements };
    await expect(createPrice(f.admin, { ...input, requestId: key(), amountMinor: 0 })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    const prices = await Promise.all([createPrice(f.admin, input), createPrice(f.admin, input)]);
    expect(prices[0].id).toBe(prices[1].id);
    expect(prices[0].version).toBe(2);
    expect((await createPrice(f.admin, { ...input, requestId: key() })).id).toBe(prices[0].id);
    expect(await prisma.saasPlanPrice.count({ where: { planId: f.plan.id, interval: "MONTH" } })).toBe(2);
    await expect(createPrice(f.admin, { ...input, amountMinor: 140_000 })).rejects.toMatchObject({ code: "REPLAY_CONFLICT" });
    await expect(enrollTrial(f.admin, { requestId: key(), storeId: f.otherStore.id, priceId: f.price.id, trialDays: 14 })).rejects.toMatchObject({ code: "PRICE_NOT_PUBLISHED" });
    await expect(enrollTrial(f.admin, { requestId: key(), storeId: f.store.id, priceId: prices[0].id, trialDays: 14 })).rejects.toMatchObject({ code: "ALREADY_ENROLLED" });
    expect(await prisma.saasSubscription.findUnique({ where: { storeId: f.otherStore.id } })).toBeNull();
    const revision = await prisma.$queryRaw<{ saasQuotaRevision: bigint }[]>`SELECT "saasQuotaRevision" FROM "Store" WHERE id = ${f.store.id}`;
    expect(revision[0]?.saasQuotaRevision).toBe(BigInt(1));
    expect(await prisma.saasPlanPrice.findUnique({ where: { id: f.price.id } })).toMatchObject({ amountMinor: 129_900, version: 1 });
    expect(await prisma.saasPlatformAudit.count({ where: { requestId: input.requestId } })).toBe(1);
    await expect(prisma.saasPlanPrice.update({ where: { id: f.price.id }, data: { amountMinor: 1 } })).rejects.toThrow();
    await expect(prisma.saasPlatformAudit.delete({ where: { requestId: input.requestId } })).rejects.toThrow();
  });

  it("atomically records verified receipt, serializes duplicate retries, rejects conflicting keys and reused bank references", async () => {
    const f = await fixture();
    const input = f.paymentInput();
    await expect(recordBankPayment(f.admin, { ...input, amountMinor: 1 })).rejects.toMatchObject({ code: "AMOUNT_MISMATCH" });
    expect(await prisma.saasPlatformAudit.findUnique({ where: { requestId: input.requestId } })).toBeNull();
    const payments = await Promise.all([recordBankPayment(f.admin, input), recordBankPayment(f.admin, input)]);
    expect(payments[0].id).toBe(payments[1].id);
    expect(payments[0].periodStart).toEqual(f.sub.accessUntil);
    expect(payments[0].previousAccessUntil).toEqual(f.sub.accessUntil);
    const current = await prisma.saasSubscription.findUniqueOrThrow({ where: { id: f.sub.id } });
    expect(current).toMatchObject({ state: "ACTIVE", accessUntil: payments[0].periodEnd, graceUntil: payments[0].appliedGraceUntil });
    expect(await prisma.saasPayment.count({ where: { subscriptionId: f.sub.id } })).toBe(1);
    expect(await prisma.saasPlatformAudit.count({ where: { requestId: input.requestId } })).toBe(1);
    await expect(recordBankPayment(f.admin, { ...input, graceDays: 8 })).rejects.toMatchObject({ code: "REPLAY_CONFLICT" });
    await expect(recordBankPayment(f.admin, { ...input, requestId: key() })).rejects.toMatchObject({ code: "BANK_REFERENCE_CONFLICT" });
    await expect(recordBankPayment(f.admin, f.paymentInput({ receivedAt: new Date(Date.now() + 60_000) }))).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(prisma.saasPayment.delete({ where: { id: payments[0].id } })).rejects.toThrow();
    expect(await prisma.saasPayment.count({ where: { subscriptionId: f.sub.id } })).toBe(1);
    expect(await prisma.saasSubscription.findUnique({ where: { storeId: f.otherStore.id } })).toBeNull();
    // Even successful idempotent results require a valid session at replay time.
    await prisma.saasPlatformSession.delete({ where: { id: f.admin.sessionId } });
    await expect(recordBankPayment(f.admin, input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const newSession = await prisma.saasPlatformSession.create({ data: { adminId: f.admin.id, tokenHash: randomBytes(32).toString("hex"), expiresAt: new Date(Date.now() + 60 * 60_000) } });
    expect((await recordBankPayment({ id: f.admin.id, sessionId: newSession.id }, input)).id).toBe(payments[0].id);
  });

  it("serializes concurrent separate renewals and reverses only the last valid payment in order, preserving records", async () => {
    const f = await fixture();
    const [a, b] = await Promise.all([recordBankPayment(f.admin, f.paymentInput()), recordBankPayment(f.admin, f.paymentInput())]);
    const [first, last] = [a, b].sort((x, y) => x.periodEnd.getTime() - y.periodEnd.getTime());
    expect(last.periodStart).toEqual(first.periodEnd);
    await expect(reverseBankPayment(f.admin, { requestId: key(), paymentId: first.id, reason: "Yanlış ödeme kaydı" })).rejects.toMatchObject({ code: "REVERSAL_ORDER" });
    const reversalInput = { requestId: key(), paymentId: last.id, reason: "Mükerrer banka bildirimi düzeltmesi" };
    const reversal = await reverseBankPayment(f.admin, reversalInput);
    expect((await reverseBankPayment(f.admin, reversalInput)).id).toBe(reversal.id);
    await expect(reverseBankPayment(f.admin, { ...reversalInput, reason: "Farklı gerekçe" })).rejects.toMatchObject({ code: "REPLAY_CONFLICT" });
    expect(await prisma.saasSubscription.findUniqueOrThrow({ where: { id: f.sub.id } })).toMatchObject({ accessUntil: first.periodEnd, state: "ACTIVE" });
    await reverseBankPayment(f.admin, { requestId: key(), paymentId: first.id, reason: "Son kalan hatalı ödeme" });
    expect(await prisma.saasSubscription.findUniqueOrThrow({ where: { id: f.sub.id } })).toMatchObject({ state: "TRIAL", accessUntil: f.sub.accessUntil, graceUntil: null, priceId: f.price.id });
    expect(await prisma.saasPayment.count({ where: { subscriptionId: f.sub.id } })).toBe(2);
    expect(await prisma.saasPaymentReversal.count({ where: { payment: { subscriptionId: f.sub.id } } })).toBe(2);
    await expect(prisma.saasPaymentReversal.update({ where: { id: reversal.id }, data: { reason: "değiştir" } })).rejects.toThrow();
  });

  it("prevents unpaid/reactivated trial access, preserves suspension through payment, and does not extend an access window with a status change", async () => {
    const f = await fixture();
    const subId = f.sub.id;
    await expect(setSubscriptionState(f.admin, { requestId: key(), subscriptionId: subId, state: "ACTIVE" })).rejects.toMatchObject({ code: "PAYMENT_REQUIRED" });
    await setSubscriptionState(f.admin, { requestId: key(), subscriptionId: subId, state: "SUSPENDED" });
    await expect(setSubscriptionState(f.admin, { requestId: key(), subscriptionId: subId, state: "CANCELED" })).rejects.toMatchObject({ code: "STATE_TRANSITION" });
    const payment = await recordBankPayment(f.admin, f.paymentInput());
    expect(await prisma.saasSubscription.findUniqueOrThrow({ where: { id: subId } })).toMatchObject({ state: "SUSPENDED", accessUntil: payment.periodEnd });
    const active = await setSubscriptionState(f.admin, { requestId: key(), subscriptionId: subId, state: "ACTIVE" });
    expect(active).toMatchObject({ state: "ACTIVE", accessUntil: payment.periodEnd, graceUntil: payment.appliedGraceUntil });
    await setSubscriptionState(f.admin, { requestId: key(), subscriptionId: subId, state: "CANCELED" });
    await expect(reverseBankPayment(f.admin, { requestId: key(), paymentId: payment.id, reason: "Sonraki abonelik durumu değişmiş" })).rejects.toMatchObject({ code: "REVERSAL_ORDER" });
    expect(await prisma.saasSubscription.findUniqueOrThrow({ where: { id: subId } })).toMatchObject({ state: "CANCELED", accessUntil: payment.periodEnd });
  });
});
