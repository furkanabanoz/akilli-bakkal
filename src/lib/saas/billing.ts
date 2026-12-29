import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  BillingError, billingPeriodEnd, boundedInteger, normalizeBankReference, normalizePlanCode,
  normalizedText, parseEntitlements, parseInterval, parseMinorAmount, plusUtcDays, validDate,
} from "./billing-policy";
import { subscriptionAccess } from "./subscription-policy";
import { PLATFORM_IDENTITY_ISSUER } from "./admin-auth-crypto";
import { paidBillingEnabled } from "./commercial-mode";

export { BillingError } from "./billing-policy";
function requirePaidBilling() {
  if (!paidBillingEnabled()) throw new BillingError("BILLING_DISABLED", "Ücretsiz kullanım etkin. Ücretli abonelik ve ödeme işlemleri kapalı.");
}


type Tx = Prisma.TransactionClient;
type Request = { requestId: string };
/** Obtained only from the verified platform-session guard, never a request field. */
export type BillingActor = Readonly<{ id: string; sessionId: string }>;
export type CreatePlanInput = Request & { code: string; name: string };
export type SetPlanEnabledInput = Request & { planId: string; enabled: boolean };
export type CreatePriceInput = Request & { planId: string; interval: "MONTH" | "YEAR"; amountMinor: number; entitlements: unknown };
export type EnrollTrialInput = Request & { storeId: string; priceId: string; trialDays: number };
export type BankPaymentInput = Request & {
  subscriptionId: string; priceId: string; bankAccount: string; bankReference: string;
  amountMinor: number; receivedAt: Date; graceDays: number;
};
export type ReversePaymentInput = Request & { paymentId: string; reason: string };
export type StateInput = Request & { subscriptionId: string; state: "ACTIVE" | "CANCELED" | "SUSPENDED" };

function id(value: unknown): string {
  const result = normalizedText(value, 1, 128, "Kimlik");
  if (!/^[A-Za-z0-9_:-]+$/.test(result)) throw new BillingError("INVALID_INPUT", "Geçersiz kimlik.");
  return result;
}
function requestKey(value: unknown): string {
  const result = normalizedText(value, 16, 96, "İşlem anahtarı");
  if (!/^[A-Za-z0-9_-]+$/.test(result)) throw new BillingError("INVALID_INPUT", "Geçersiz işlem anahtarı.");
  return result;
}
function equalDate(a: Date | null, b: Date | null): boolean {
  return a?.getTime() === b?.getTime();
}
async function lock(tx: Tx, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`saas:${key}`}, 0))`;
}
async function activeActor(tx: Tx, actorId: string, sessionId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SaasPlatformAdmin" WHERE id = ${actorId} AND active = true AND "identityIssuer" = ${PLATFORM_IDENTITY_ISSUER} FOR SHARE`;
  if (rows.length !== 1) throw new BillingError("FORBIDDEN", "Platform yöneticisi yetkisi gerekli.");
  // Recheck the session after the request lock. The shared locks serialize
  // billing with admin deactivation/credential rotation and session revocation.
  const sessions = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SaasPlatformSession" WHERE id = ${sessionId} AND "adminId" = ${actorId} AND "expiresAt" > (clock_timestamp() AT TIME ZONE 'UTC') FOR SHARE`;
  if (sessions.length !== 1) throw new BillingError("FORBIDDEN", "Platform oturumu geçersiz veya süresi dolmuş.");
}
async function lockPlan(tx: Tx, planId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SaasPlan" WHERE id = ${planId} FOR UPDATE`;
  if (rows.length !== 1) throw new BillingError("NOT_FOUND", "Paket bulunamadı.");
}
async function lockSubscription(tx: Tx, subscriptionId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SaasSubscription" WHERE id = ${subscriptionId} FOR UPDATE`;
  if (rows.length !== 1) throw new BillingError("NOT_FOUND", "Abonelik bulunamadı.");
}

/** The payload contains canonical validated values in a stable property order (never arbitrary JSON). */
async function command<T extends { id: string }>(
  actor: BillingActor, rawRequestId: string, action: string, targetType: string,
  payload: object, read: (tx: Tx, targetId: string) => Promise<T>, write: (tx: Tx, verifiedActorId: string) => Promise<T>,
): Promise<T> {
  const actorId = id(actor.id);
  const sessionId = id(actor.sessionId);
  const requestId = requestKey(rawRequestId);
  const requestHash = createHash("sha256").update(JSON.stringify({ action, payload })).digest("hex");
  return prisma.$transaction(async (tx) => {
    // Serialize replays globally, independently of target/actor. A collision of the
    // advisory hash only serializes unrelated writes; it cannot grant access.
    await lock(tx, `request:${requestId}`);
    await activeActor(tx, actorId, sessionId);
    const prior = await tx.saasPlatformAudit.findUnique({ where: { requestId } });
    if (prior) {
      if (prior.actorId !== actorId || prior.action !== action || prior.targetType !== targetType || prior.requestHash !== requestHash) {
        throw new BillingError("REPLAY_CONFLICT", "Bu işlem anahtarı farklı bir komut için kullanılmış.");
      }
      return read(tx, prior.targetId);
    }
    const result = await write(tx, actorId);
    await tx.saasPlatformAudit.create({ data: { actorId, action, targetType, targetId: result.id, requestId, requestHash } });
    return result;
  }, { maxWait: 10_000, timeout: 20_000 });
}

async function currentPublishedPrice(tx: Tx, priceId: string) {
  const candidate = await tx.saasPlanPrice.findUnique({ where: { id: priceId } });
  if (!candidate) throw new BillingError("NOT_FOUND", "Paket fiyatı bulunamadı.");
  await lockPlan(tx, candidate.planId);
  const plan = await tx.saasPlan.findUniqueOrThrow({ where: { id: candidate.planId } });
  const latest = await tx.saasPlanPrice.findFirst({ where: { planId: candidate.planId, interval: candidate.interval }, orderBy: { version: "desc" } });
  if (!plan.enabled || latest?.id !== priceId) throw new BillingError("PRICE_NOT_PUBLISHED", "Yalnızca yayındaki güncel fiyat seçilebilir.");
  parseMinorAmount(candidate.amountMinor);
  parseEntitlements(candidate.entitlements);
  return candidate;
}

export async function createPlan(actor: BillingActor, input: CreatePlanInput) {
  const payload = { code: normalizePlanCode(input.code), name: normalizedText(input.name, 2, 80, "Paket adı") };
  return command(actor, input.requestId, "PLAN_CREATE", "PLAN", payload,
    (tx, targetId) => tx.saasPlan.findUniqueOrThrow({ where: { id: targetId } }),
    async (tx) => {
      await lock(tx, `plan-code:${payload.code}`);
      if (await tx.saasPlan.findUnique({ where: { code: payload.code } })) throw new BillingError("PLAN_CODE_CONFLICT", "Bu paket kodu kullanılıyor.");
      return tx.saasPlan.create({ data: payload });
    });
}

export async function setPlanEnabled(actor: BillingActor, input: SetPlanEnabledInput) {
  if (input.enabled === true) requirePaidBilling();
  const planId = id(input.planId);
  if (typeof input.enabled !== "boolean") throw new BillingError("INVALID_INPUT", "Paket durumu geçersiz.");
  const payload = { planId, enabled: input.enabled };
  return command(actor, input.requestId, "PLAN_PUBLICATION", "PLAN", payload,
    (tx, targetId) => tx.saasPlan.findUniqueOrThrow({ where: { id: targetId } }),
    async (tx) => {
      await lockPlan(tx, planId);
      if (payload.enabled) {
        const month = await tx.saasPlanPrice.findFirst({ where: { planId, interval: "MONTH" }, orderBy: { version: "desc" } });
        const year = await tx.saasPlanPrice.findFirst({ where: { planId, interval: "YEAR" }, orderBy: { version: "desc" } });
        if (!month && !year) throw new BillingError("PRICE_REQUIRED", "Paketi yayınlamadan önce fiyat tanımlayın.");
        for (const price of [month, year]) if (price) { parseMinorAmount(price.amountMinor); parseEntitlements(price.entitlements); }
      }
      return tx.saasPlan.update({ where: { id: planId }, data: { enabled: payload.enabled } });
    });
}

export async function createPrice(actor: BillingActor, input: CreatePriceInput) {
  const payload = { planId: id(input.planId), interval: parseInterval(input.interval), amountMinor: parseMinorAmount(input.amountMinor), entitlements: parseEntitlements(input.entitlements) };
  return command(actor, input.requestId, "PRICE_CREATE", "PRICE", payload,
    (tx, targetId) => tx.saasPlanPrice.findUniqueOrThrow({ where: { id: targetId } }),
    async (tx) => {
      await lockPlan(tx, payload.planId);
      const last = await tx.saasPlanPrice.findFirst({ where: { planId: payload.planId, interval: payload.interval }, orderBy: { version: "desc" } });
      // A refreshed form may submit the same intent under a new request ID.
      // No version is needed if the current contractual terms are unchanged.
      if (last && last.amountMinor === payload.amountMinor && last.currency === "TRY") {
        try {
          if (JSON.stringify(parseEntitlements(last.entitlements)) === JSON.stringify(payload.entitlements)) return last;
        } catch (error) {
          // A malformed draft recorded outside this service must not prevent a
          // corrected price from being created. It is never edited in place.
          if (!(error instanceof BillingError)) throw error;
        }
      }
      if ((last?.version ?? 0) >= 2_147_483_647) throw new BillingError("PRICE_VERSION_LIMIT", "Fiyat sürümü sınırına ulaşıldı.");
      return tx.saasPlanPrice.create({ data: { ...payload, version: (last?.version ?? 0) + 1 } });
    });
}

export async function enrollTrial(actor: BillingActor, input: EnrollTrialInput) {
  requirePaidBilling();
  const payload = { storeId: id(input.storeId), priceId: id(input.priceId), trialDays: boundedInteger(input.trialDays, 1, 90, "Deneme süresi") };
  return command(actor, input.requestId, "TRIAL_ENROLL", "SUBSCRIPTION", payload,
    (tx, targetId) => tx.saasSubscription.findUniqueOrThrow({ where: { id: targetId } }),
    async (tx) => {
      await lock(tx, `store:${payload.storeId}`);
      if (!await tx.store.findUnique({ where: { id: payload.storeId }, select: { id: true } })) throw new BillingError("NOT_FOUND", "İşletme bulunamadı.");
      if (await tx.saasSubscription.findUnique({ where: { storeId: payload.storeId } })) throw new BillingError("ALREADY_ENROLLED", "İşletme zaten abonelik sisteminde kayıtlı.");
      // Tenant quota writes take the shared form of the same enrollment lock
      // before advancing this row. Bumping the row during enrollment also makes
      // an older SERIALIZABLE import snapshot abort, instead of grandfathering
      // a newly enrolled store from a stale snapshot.
      const changed = await tx.$executeRaw`UPDATE "Store" SET "saasQuotaRevision" = "saasQuotaRevision" + 1 WHERE id = ${payload.storeId}`;
      if (changed !== 1) throw new BillingError("NOT_FOUND", "İşletme bulunamadı.");
      await currentPublishedPrice(tx, payload.priceId);
      return tx.saasSubscription.create({ data: { storeId: payload.storeId, priceId: payload.priceId, state: "TRIAL", accessUntil: plusUtcDays(new Date(), payload.trialDays), graceUntil: null } });
    });
}

export async function recordBankPayment(actor: BillingActor, input: BankPaymentInput) {
  requirePaidBilling();
  const payload = {
    subscriptionId: id(input.subscriptionId), priceId: id(input.priceId),
    bankReference: normalizeBankReference(input.bankAccount, input.bankReference),
    amountMinor: parseMinorAmount(input.amountMinor), receivedAt: validDate(input.receivedAt, "Ödeme tarihi"),
    graceDays: boundedInteger(input.graceDays, 0, 30, "Ek süre"),
  };
  const idempotencyKey = requestKey(input.requestId);
  return command(actor, idempotencyKey, "BANK_PAYMENT", "PAYMENT", payload,
    (tx, targetId) => tx.saasPayment.findUniqueOrThrow({ where: { id: targetId } }),
    async (tx, verifiedActorId) => {
      await lockSubscription(tx, payload.subscriptionId);
      await lock(tx, `bank-ref:${payload.bankReference}`);
      const sub = await tx.saasSubscription.findUniqueOrThrow({ where: { id: payload.subscriptionId } });
      if (await tx.saasPayment.findUnique({ where: { bankReference: payload.bankReference } })) throw new BillingError("BANK_REFERENCE_CONFLICT", "Bu banka işlemi daha önce kaydedilmiş. Ters kayıt işlem referansını yeniden kullanılabilir yapmaz.");
      if (await tx.saasPayment.findUnique({ where: { idempotencyKey } })) throw new BillingError("REPLAY_CONFLICT", "Bu işlem anahtarı daha önce kaydedilmiş.");
      const now = new Date();
      if (payload.receivedAt.getTime() > now.getTime()) throw new BillingError("INVALID_INPUT", "Ödeme tarihi gelecekte olamaz.");
      // Grandfather the contracted price, even when the plan is no longer sold.
      // A voluntary price/plan change is allowed only at/after the paid boundary:
      // never silently replace the customer's already purchased entitlements.
      const price = sub.priceId === payload.priceId
        ? await tx.saasPlanPrice.findUniqueOrThrow({ where: { id: sub.priceId } })
        : await currentPublishedPrice(tx, payload.priceId);
      if (payload.priceId !== sub.priceId && sub.accessUntil.getTime() > now.getTime() && sub.state !== "TRIAL") {
        throw new BillingError("PRICE_CHANGE_EARLY", "Mevcut ücretli dönem bitmeden paket değişikliği yapılamaz.");
      }
      parseEntitlements(price.entitlements);
      if (price.currency !== "TRY" || price.amountMinor <= 0 || price.amountMinor !== payload.amountMinor) throw new BillingError("AMOUNT_MISMATCH", "Ödeme tutarı seçilen ücretli paketin tam TRY fiyatı olmalıdır.");
      const periodStart = new Date(Math.max(now.getTime(), sub.accessUntil.getTime()));
      const periodEnd = billingPeriodEnd(periodStart, price.interval);
      const appliedGraceUntil = payload.graceDays ? plusUtcDays(periodEnd, payload.graceDays) : null;
      const payment = await tx.saasPayment.create({ data: {
        subscriptionId: sub.id, priceId: price.id, recordedById: verifiedActorId,
        bankReference: payload.bankReference, amountMinor: payload.amountMinor, idempotencyKey,
        receivedAt: payload.receivedAt, periodStart, periodEnd, appliedGraceUntil,
        previousPriceId: sub.priceId, previousState: sub.state, previousAccessUntil: sub.accessUntil,
        previousGraceUntil: sub.graceUntil,
      } });
      await tx.saasSubscription.update({ where: { id: sub.id }, data: {
        priceId: price.id, state: sub.state === "SUSPENDED" ? "SUSPENDED" : "ACTIVE", accessUntil: periodEnd, graceUntil: appliedGraceUntil,
      } });
      return payment;
    });
}

export async function reverseBankPayment(actor: BillingActor, input: ReversePaymentInput) {
  const payload = { paymentId: id(input.paymentId), reason: normalizedText(input.reason, 5, 400, "Ters kayıt gerekçesi") };
  return command(actor, input.requestId, "BANK_PAYMENT_REVERSE", "PAYMENT_REVERSAL", payload,
    (tx, targetId) => tx.saasPaymentReversal.findUniqueOrThrow({ where: { id: targetId } }),
    async (tx, verifiedActorId) => {
      const payment = await tx.saasPayment.findUnique({ where: { id: payload.paymentId } });
      if (!payment) throw new BillingError("NOT_FOUND", "Ödeme kaydı bulunamadı.");
      await lockSubscription(tx, payment.subscriptionId);
      if (await tx.saasPaymentReversal.findUnique({ where: { paymentId: payment.id } })) throw new BillingError("PAYMENT_ALREADY_REVERSED", "Ödeme zaten ters kayıtla düzeltilmiş.");
      const latest = await tx.saasPayment.findFirst({ where: { subscriptionId: payment.subscriptionId, reversal: null }, orderBy: [{ periodEnd: "desc" }, { id: "desc" }] });
      const sub = await tx.saasSubscription.findUniqueOrThrow({ where: { id: payment.subscriptionId } });
      const appliedState = payment.previousState === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
      if (latest?.id !== payment.id || sub.state !== appliedState || sub.priceId !== payment.priceId || !equalDate(sub.accessUntil, payment.periodEnd) || !equalDate(sub.graceUntil, payment.appliedGraceUntil)) {
        throw new BillingError("REVERSAL_ORDER", "Yalnızca son geçerli ödeme, sonraki abonelik değişiklikleri yoksa ters kaydedilebilir.");
      }
      const reversal = await tx.saasPaymentReversal.create({ data: { paymentId: payment.id, recordedById: verifiedActorId, reason: payload.reason } });
      await tx.saasSubscription.update({ where: { id: sub.id }, data: {
        priceId: payment.previousPriceId, state: payment.previousState,
        accessUntil: payment.previousAccessUntil, graceUntil: payment.previousGraceUntil,
      } });
      return reversal;
    });
}

export async function setSubscriptionState(actor: BillingActor, input: StateInput) {
  if (input.state === "ACTIVE") requirePaidBilling();
  if (!["ACTIVE", "CANCELED", "SUSPENDED"].includes(input.state)) throw new BillingError("INVALID_INPUT", "Abonelik durumu geçersiz.");
  const payload = { subscriptionId: id(input.subscriptionId), state: input.state };
  return command(actor, input.requestId, "SUBSCRIPTION_STATE", "SUBSCRIPTION", payload,
    (tx, targetId) => tx.saasSubscription.findUniqueOrThrow({ where: { id: targetId } }),
    async (tx) => {
      await lockSubscription(tx, payload.subscriptionId);
      const sub = await tx.saasSubscription.findUniqueOrThrow({ where: { id: payload.subscriptionId } });
      if (payload.state === "CANCELED" && sub.state === "SUSPENDED") throw new BillingError("STATE_TRANSITION", "Askıya alınmış abonelik doğrudan iptal durumuna geçirilemez.");
      if (payload.state === "ACTIVE") {
        const matchingPayment = await tx.saasPayment.findFirst({ where: { subscriptionId: sub.id, priceId: sub.priceId, periodEnd: sub.accessUntil, reversal: null } });
        if (!matchingPayment || subscriptionAccess({ ...sub, state: "ACTIVE" }, new Date()) !== "FULL") throw new BillingError("PAYMENT_REQUIRED", "Geçerli ücretli dönem olmadan abonelik etkinleştirilemez.");
      }
      return tx.saasSubscription.update({ where: { id: sub.id }, data: { state: payload.state } });
    });
}
