import "server-only";

import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { bankTransferConfig, entitlementPresentation, supportEmail } from "./customer-presentation";
import { tenantAccess } from "./tenant-policy";
import { parseEntitlements, parseMinorAmount, SAAS_MODULES } from "./billing-policy";
import { paidBillingEnabled, commercialEnforcementEnabled } from "./commercial-mode";

export const freeAccessEntitlements = () => entitlementPresentation({ maxUsers: null, maxProducts: null, modules: SAAS_MODULES });

/** The public catalog cannot return disabled plans, historic prices, or customer data. */
export async function publishedSaasPlans() {
  if (!paidBillingEnabled()) return [];
  const prices = await prisma.saasPlanPrice.findMany({
    where: { currency: "TRY", plan: { enabled: true } },
    distinct: ["planId", "interval"],
    orderBy: [{ planId: "asc" }, { interval: "asc" }, { version: "desc" }],
    select: {
      interval: true, amountMinor: true, entitlements: true,
      plan: { select: { name: true, code: true } },
    },
  });
  return prices.map(price => ({
    plan: price.plan.name, code: price.plan.code,
    interval: price.interval, amountMinor: parseMinorAmount(price.amountMinor),
    entitlements: entitlementPresentation(parseEntitlements(price.entitlements)),
  })).sort((a, b) => a.plan.localeCompare(b.plan, "tr-TR") || (a.interval === b.interval ? 0 : a.interval === "MONTH" ? -1 : 1));
}

const HISTORY_LIMIT = 25;
export const PAYMENT_HISTORY_PAGE_SIZE = HISTORY_LIMIT;

/** Derive store scope from a freshly verified OWNER. Never accept a store ID from the caller. */
export async function loadOwnerSubscription(page: number) {
  const owner = await requireWorkspaceRole(["OWNER"], "/subscription");
  const safePage = Number.isSafeInteger(page) && page >= 1 && page <= 10_000 ? page : 1;
  const store = await prisma.store.findUniqueOrThrow({
    where: { id: owner.storeId },
    select: { saasLegacyAccess: true, saasSubscription: { select: {
      state: true, accessUntil: true, graceUntil: true,
      price: { select: {
        amountMinor: true, interval: true, version: true, entitlements: true,
        plan: { select: { name: true, enabled: true } },
      } },
      payments: {
        skip: (safePage - 1) * HISTORY_LIMIT,
        take: HISTORY_LIMIT + 1,
        orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
        select: {
          id: true, amountMinor: true, receivedAt: true, periodStart: true, periodEnd: true,
          price: { select: { interval: true, version: true } },
          reversal: { select: { createdAt: true } },
        },
      },
    } } },
  });
  const subscription = store.saasSubscription;
  const email = supportEmail(process.env.SAAS_SUPPORT_EMAIL);
  const common = {
    storeName: owner.storeName,
    legacyAccess: store.saasLegacyAccess,
    freeAccess: !paidBillingEnabled(),
    enforcementEnabled: commercialEnforcementEnabled(),
    supportEmail: email,
  };
  if (!subscription) return { ...common, subscription: null, bank: null, payments: [], hasNext: false, page: 1 };
  // Payment instructions are never shown to an unenrolled customer or to public visitors.
  const bank = !common.freeAccess && email && /^[A-Za-z0-9][A-Za-z0-9._/-]{1,39}$/.test(process.env.SAAS_BANK_ACCOUNT_NAMESPACE ?? "") && subscription.price.amountMinor > 0
    ? bankTransferConfig(process.env.SAAS_BANK_IBAN, process.env.SAAS_BANK_BENEFICIARY) : null;
  return {
    ...common,
    subscription: {
      state: subscription.state,
      accessUntil: subscription.accessUntil,
      graceUntil: subscription.graceUntil,
      access: tenantAccess(true, { saasLegacyAccess: store.saasLegacyAccess, subscription: { ...subscription, entitlements: subscription.price.entitlements } }).mode,
      plan: subscription.price.plan.name,
      planEnabled: subscription.price.plan.enabled,
      priceVersion: subscription.price.version,
      amountMinor: subscription.price.amountMinor,
      interval: subscription.price.interval,
      entitlements: entitlementPresentation(subscription.price.entitlements),
    },
    bank,
    payments: subscription.payments.slice(0, HISTORY_LIMIT),
    hasNext: subscription.payments.length > HISTORY_LIMIT && safePage < 10_000,
    page: safePage,
  };
}
