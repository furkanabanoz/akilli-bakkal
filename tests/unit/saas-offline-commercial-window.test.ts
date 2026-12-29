import { describe, expect, it } from "vitest";
import { offlineCommercialWindowAllowsSale } from "../../src/lib/offline/commercial-window";
import { tenantAccess } from "../../src/lib/saas/tenant-policy";

const now = Date.parse("2027-01-01T10:00:00Z");
describe("SaaS offline commercial window", () => {
  it("preserves old/disabled catalogs and denies newly created transactions at the exact paid boundary, including clock rollback", () => {
    const lastVerifiedAt = new Date(now).toISOString();
    const commercialWriteUntil = new Date(now + 3_600_000).toISOString();
    expect(offlineCommercialWindowAllowsSale({ lastVerifiedAt }, now)).toBe(true);
    expect(offlineCommercialWindowAllowsSale({ lastVerifiedAt, commercialWriteUntil: null }, now)).toBe(true);
    const cached = { lastVerifiedAt, commercialWriteUntil };
    expect(offlineCommercialWindowAllowsSale(cached, now + 3_599_999)).toBe(true);
    expect(offlineCommercialWindowAllowsSale(cached, now + 3_600_000)).toBe(false);
    expect(offlineCommercialWindowAllowsSale(cached, now - 60_001)).toBe(false);
    expect(offlineCommercialWindowAllowsSale({ ...cached, commercialWriteUntil: "invalid" }, now)).toBe(false);
    expect(offlineCommercialWindowAllowsSale({ ...cached, commercialWriteUntil: new Date(0).toISOString() }, now)).toBe(false);
  });
  it("projects exactly the server-approved trial, paid or grace boundary and never a suspended window", () => {
    const accessUntil = new Date(now + 60_000);
    const graceUntil = new Date(now + 120_000);
    const entitlements = { maxUsers: null, maxProducts: null, modules: ["POS", "INVENTORY", "CASH"] };
    for (const state of ["TRIAL", "ACTIVE", "PAST_DUE", "CANCELED", "SUSPENDED"] as const) {
      const access = tenantAccess(true, { saasLegacyAccess: false, subscription: {state, accessUntil, graceUntil, entitlements} }, new Date(now));
      if (state === "SUSPENDED") expect(access.mode).toBe("READ_ONLY");
      else expect(access).toMatchObject({mode: "FULL", writeUntil: state === "ACTIVE" || state === "PAST_DUE" ? graceUntil : accessUntil});
    }
  });
});
