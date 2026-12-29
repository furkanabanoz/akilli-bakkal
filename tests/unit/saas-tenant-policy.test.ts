import { describe, it, expect } from "vitest";
import { commercialWriteError, tenantAccess } from "@/lib/saas/tenant-policy";
const now = new Date("2027-01-01T00:00:00Z");
const valid = { state: "ACTIVE" as const, accessUntil: new Date("2027-02-01T00:00:00Z"), graceUntil: null, entitlements: { maxUsers: 2, maxProducts: 10, modules: ["POS", "INVENTORY", "CASH"] } };
describe("SaaS tenant rollout", () => {
  it("is opt-in and does not apply paid access when disabled", () => {
    expect(tenantAccess(false, null, now).mode).toBe("FULL");
    expect(tenantAccess(false, {saasLegacyAccess:false,subscription:null}, now).source).toBe("DISABLED");
  });
  it("grandfathers only existing stores without a commercial subscription", () => {
    expect(tenantAccess(true, {saasLegacyAccess:true,subscription:null}, now).mode).toBe("FULL");
    expect(tenantAccess(true, {saasLegacyAccess:false,subscription:null}, now).mode).toBe("READ_ONLY");
    expect(tenantAccess(true, {saasLegacyAccess:true,subscription:{...valid,state:"SUSPENDED"}}, now).mode).toBe("READ_ONLY");
  });
  it("isolates module access and fails closed on malformed rights", () => {
    const access = tenantAccess(true,{saasLegacyAccess:false,subscription:valid},now);
    expect(commercialWriteError(access,"POS")).toBeNull();
    expect(commercialWriteError(access,"CUSTOMERS")).toBe("SAAS_MODULE_UNAVAILABLE");
    expect(tenantAccess(true,{saasLegacyAccess:true,subscription:{...valid,entitlements:{}}},now)).toMatchObject({mode:"READ_ONLY",source:"INVALID"});
  });
  it("keeps historical read and expiry decisions independent from legacy access", () => {
    expect(commercialWriteError(tenantAccess(true,{saasLegacyAccess:true,subscription:valid},valid.accessUntil),"POS")).toBe("SAAS_READ_ONLY");
    expect(tenantAccess(true,null,now).source).toBe("INVALID");
  });
});
