import { parseEntitlements, type Entitlements, type SaasModule } from "./billing-policy";
import { subscriptionAccess, type SubscriptionWindow } from "./subscription-policy";

export type TenantAccess =
  | { mode: "FULL"; source: "DISABLED" | "LEGACY"; entitlements: null }
  | { mode: "FULL"; source: "SUBSCRIPTION"; entitlements: Entitlements; writeUntil: Date }
  | { mode: "READ_ONLY"; source: "SUBSCRIPTION" | "UNENROLLED" | "INVALID"; entitlements: null };

export function tenantAccess(
  enforce: boolean,
  store: { saasLegacyAccess: boolean; subscription: (SubscriptionWindow & { entitlements: unknown }) | null } | null,
  now = new Date(),
): TenantAccess {
  if (!enforce) return { mode: "FULL", source: "DISABLED", entitlements: null };
  if (!store) return { mode: "READ_ONLY", source: "INVALID", entitlements: null };
  if (!store.subscription) return store.saasLegacyAccess
    ? { mode: "FULL", source: "LEGACY", entitlements: null }
    : { mode: "READ_ONLY", source: "UNENROLLED", entitlements: null };
  if (subscriptionAccess(store.subscription, now) !== "FULL") return { mode: "READ_ONLY", source: "SUBSCRIPTION", entitlements: null };
  try {
    const { state, accessUntil, graceUntil } = store.subscription;
    const writeUntil = (state === "ACTIVE" || state === "PAST_DUE") ? graceUntil ?? accessUntil : accessUntil;
    return { mode: "FULL", source: "SUBSCRIPTION", entitlements: parseEntitlements(store.subscription.entitlements), writeUntil };
  }
  catch { return { mode: "READ_ONLY", source: "INVALID", entitlements: null }; }
}

export function commercialWriteError(access: TenantAccess, module?: SaasModule): "SAAS_READ_ONLY" | "SAAS_MODULE_UNAVAILABLE" | null {
  if (access.mode !== "FULL") return "SAAS_READ_ONLY";
  if (module && access.entitlements && !access.entitlements.modules.includes(module)) return "SAAS_MODULE_UNAVAILABLE";
  return null;
}
