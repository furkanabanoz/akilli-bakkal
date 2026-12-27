import "server-only";
import { Prisma } from "@/generated/prisma/client";

/** New product-quantity accounts are available to OWNER after accounting
 * activation, zero legacy balance and documented agreement. Operators can
 * still disable new activations immediately with the server-side kill switch.
 * This does not enable price-difference settlements or convert old debt. */
export function isProductCreditActivationEnabled() {
  const flag = process.env.PRODUCT_CREDIT_ACTIVATION_ENABLED;
  return flag === undefined || flag === "1";
}

export async function checkProductCreditActivation(tx: Prisma.TransactionClient, storeId: string, customerId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${storeId}))`;
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId} AND "storeId" = ${storeId} FOR UPDATE`;
  const customer = await tx.customer.findFirst({ where: { id: customerId, storeId, active: true }, select: { balance: true, productCreditEnabled: true } });
  if (!customer) return { eligible: false as const, reason: "CUSTOMER_NOT_FOUND" };
  if (customer.productCreditEnabled) return { eligible: false as const, reason: "ALREADY_ENABLED" };
  if (!customer.balance.isZero()) return { eligible: false as const, reason: "EXISTING_MONETARY_BALANCE" };
  const open = await tx.productCreditLine.count({ where: { storeId, customerId, remainingQuantity: { gt: 0 } } });
  if (open) return { eligible: false as const, reason: "OPEN_PRODUCT_CREDIT" };
  return { eligible: true as const };
}

/** Internal: callers must authorize OWNER, require active accounting and enforce the release switch for user-facing activation. */
export async function activateProductCredit(tx: Prisma.TransactionClient, scope: { storeId: string; customerId: string; actorUserId: string }, agreementReference: string) {
  const reference = agreementReference.trim();
  if (!reference || reference.length > 128) throw new Error("PRODUCT_CREDIT_AGREEMENT_REQUIRED");
  const eligibility = await checkProductCreditActivation(tx, scope.storeId, scope.customerId);
  if (!eligibility.eligible) throw new Error(eligibility.reason);
  const agreedAt = new Date();
  const updated = await tx.customer.updateMany({
    where: { id: scope.customerId, storeId: scope.storeId, active: true, productCreditEnabled: false, balance: 0 },
    data: { productCreditEnabled: true, productCreditAgreementReference: reference, productCreditAgreedAt: agreedAt },
  });
  if (updated.count !== 1) throw new Error("PRODUCT_CREDIT_CONCURRENT_CHANGE");
  await tx.auditEvent.create({ data: { storeId: scope.storeId, actorUserId: scope.actorUserId, action: "PRODUCT_CREDIT_ACTIVATED", details: JSON.stringify({ customerId: scope.customerId, agreementReference: reference, recordedAt: agreedAt.toISOString() }) } });
}
