import { describe, expect, it } from "vitest";
import { billingPeriodEnd, normalizeBankReference, normalizePlanCode, parseEntitlements, parseMinorAmount, plusUtcDays, SAAS_MODULES } from "../../src/lib/saas/billing-policy";

const at = (text: string) => new Date(text);
describe("SaaS billing domain validation", () => {
  it("advances calendar months, including year and leap boundaries, retaining the UTC instant time", () => {
    expect(billingPeriodEnd(at("2027-01-31T12:34:56.789Z"), "MONTH").toISOString()).toBe("2027-02-28T12:34:56.789Z");
    expect(billingPeriodEnd(at("2028-01-31T12:00:00Z"), "MONTH").toISOString()).toBe("2028-02-29T12:00:00.000Z");
    expect(billingPeriodEnd(at("2028-02-29T12:00:00Z"), "YEAR").toISOString()).toBe("2029-02-28T12:00:00.000Z");
    expect(billingPeriodEnd(at("2027-12-30T12:00:00Z"), "MONTH").toISOString()).toBe("2028-01-30T12:00:00.000Z");
    expect(plusUtcDays(at("2027-02-27T23:00:00Z"), 2).toISOString()).toBe("2027-03-01T23:00:00.000Z");
    expect(() => billingPeriodEnd(at("invalid"), "MONTH")).toThrow();
  });
  it("strictly whitelists entitlement keys, valid limits and unique known modules", () => {
    const valid = { maxUsers: null, maxProducts: 20_000, modules: ["REPORTS", "POS", "INVENTORY", "CASH"] };
    expect(parseEntitlements(valid)).toEqual({ maxUsers: null, maxProducts: 20_000, modules: ["POS", "INVENTORY", "CASH", "REPORTS"] });
    expect(parseEntitlements({ maxUsers: 1, maxProducts: null, modules: SAAS_MODULES })).toMatchObject({ maxUsers: 1, maxProducts: null });
    for (const invalid of [null, [], {}, { ...valid, maxUsers: 0 }, { ...valid, maxProducts: Infinity }, { ...valid, maxProducts: "50" }, { ...valid, modules: [] }, { ...valid, modules: new Array(1) }, { ...valid, modules: ["POS", "POS"] }, { ...valid, modules: ["POS"] }, { ...valid, modules: ["POS", "INVENTORY"] }, { ...valid, modules: ["SUPER_ADMIN"] }, { ...valid, superAdmin: true }]) {
      expect(() => parseEntitlements(invalid)).toThrow();
    }
  });
  it("uses integer minor currency units, guards DB integer bounds and rejects coercion", () => {
    expect(parseMinorAmount(999)).toBe(999);
    expect(parseMinorAmount(0, true)).toBe(0);
    for (const amount of [0, -1, 0.1, "100", NaN, Infinity, 2_147_483_648]) expect(() => parseMinorAmount(amount)).toThrow();
  });
  it("normalizes references with unambiguous account namespaces", () => {
    expect(normalizeBankReference("  bank-a  ", "  Ref-123/4  ")).toBe("BANK-A:REF-123/4");
    expect(normalizeBankReference("bank-b", "Ref-123/4")).not.toBe(normalizeBankReference("bank-a", "Ref-123/4"));
    for (const pair of [["BANK:A", "X"], ["BANK", "A:B"], ["BANK", "A B"], ["BANK", "A\nB"], ["BANK", "ß"]]) expect(() => normalizeBankReference(pair[0], pair[1])).toThrow();
    expect(normalizePlanCode(" pilot-01 ")).toBe("PILOT-01");
    expect(() => normalizePlanCode("pilot 01")).toThrow();
  });
});
