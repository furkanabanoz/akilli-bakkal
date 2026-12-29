import "server-only";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { commercialWriteError, tenantAccess, type TenantAccess } from "./tenant-policy";
import type { SaasModule } from "./billing-policy";
import { commercialEnforcementEnabled } from "./commercial-mode";

function enforcementEnabled() {
  return commercialEnforcementEnabled();
}

export async function readTenantAccess(storeId: string, tx?: Prisma.TransactionClient): Promise<TenantAccess> {
  if (!enforcementEnabled()) return tenantAccess(false, null);
  if (tx) {
    // Enrollment takes the exclusive lock with the same key. Full sales use
    // shared access, so concurrent tills are never serialized by this lock.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${"saas:store:" + storeId}, 0))`;
    // Paid-window changes must not overtake an in-flight checked transaction.
    await tx.$queryRaw`SELECT id FROM "SaasSubscription" WHERE "storeId" = ${storeId} FOR SHARE`;
  }
  const store = await (tx ?? prisma).store.findUnique({
    where: { id: storeId },
    select: { saasLegacyAccess: true, saasSubscription: { select: {
      state: true, accessUntil: true, graceUntil: true, price: { select: { entitlements: true } },
    } } },
  });
  return tenantAccess(true, store && {
    saasLegacyAccess: store.saasLegacyAccess,
    subscription: store.saasSubscription && { ...store.saasSubscription, entitlements: store.saasSubscription.price.entitlements },
  });
}

export async function getCommercialWriteError(storeId: string, module?: SaasModule) {
  return commercialWriteError(await readTenantAccess(storeId), module);
}

// Called after the existing verified tenant identity and role check.
export async function requireCommercialWrite(storeId: string, module?: SaasModule) {
  const error = await getCommercialWriteError(storeId, module);
  if (error) redirect("/subscription-required?reason=" + (error === "SAAS_READ_ONLY" ? "access" : "module"));
}

/** starting a new premium analysis is not the same as reading stored financial history. */
export async function requireCommercialFeature(storeId: string, module: SaasModule) {
  await requireCommercialWrite(storeId, module);
}

export async function assertCommercialWrite(tx: Prisma.TransactionClient, storeId: string, module?: SaasModule) {
  const access = await readTenantAccess(storeId, tx);
  const error = commercialWriteError(access, module);
  if (error) throw new Error(error);
  return access;
}

/** All new catalog rows and all active staff seats count, including the owner.
 * Acquire the same transaction lock before any quota-affecting mutation.
 * Existing rows are not removed when a plan is downgraded.
 */
export async function lockCommercialQuota(tx: Prisma.TransactionClient, storeId: string) {
  if (!enforcementEnabled()) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${"saas:store:" + storeId}, 0))`;
  // A real row version update (not only an advisory lock) also forces a
  // SERIALIZABLE bulk import with a stale snapshot to abort instead of overrun.
  const changed = await tx.$executeRaw`UPDATE "Store" SET "saasQuotaRevision" = "saasQuotaRevision" + 1 WHERE id = ${storeId}`;
  if (changed !== 1) throw new Error("SAAS_READ_ONLY");
}

export async function assertCommercialQuota(tx: Prisma.TransactionClient, storeId: string, resource: "PRODUCT" | "USER", additional: number) {
  if (!enforcementEnabled()) return;
  if (!Number.isSafeInteger(additional) || additional < 0) throw new Error("SAAS_INVALID_QUOTA");
  await lockCommercialQuota(tx, storeId);
  const access = await assertCommercialWrite(tx, storeId, resource === "PRODUCT" ? "INVENTORY" : undefined);
  const maximum = resource === "PRODUCT" ? access.entitlements?.maxProducts : access.entitlements?.maxUsers;
  if (maximum == null || additional === 0) return;
  const used = resource === "PRODUCT"
    ? await tx.product.count({ where: { storeId } })
    : await tx.user.count({ where: { storeId, active: true } });
  if (used + additional > maximum) throw new Error("SAAS_QUOTA_EXCEEDED");
}
