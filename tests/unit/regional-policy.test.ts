import { describe, expect, it } from "vitest";
import { regionalPolicy, requireSupportedFiscalRegion, formatRegionalMoney, regionalBusinessDate } from "../../src/lib/regional-policy";

describe("regional policy foundation", () => {
  it("preserves Turkish defaults", () => {
    expect(regionalPolicy().currency).toBe("TRY");
    expect(requireSupportedFiscalRegion("TR").timeZone).toBe("Europe/Istanbul");
    expect(formatRegionalMoney(12.5)).toContain("12,50");
  });
  it("rejects unverified fiscal regions", () => {
    expect(() => requireSupportedFiscalRegion("IE")).toThrow("FISCAL_REGION_NOT_ENABLED");
    expect(() => regionalPolicy("XX")).toThrow("UNSUPPORTED_REGION");
  });
  it("uses regional calendar boundaries and Irish daylight saving", () => {
    expect(regionalBusinessDate(new Date("2026-12-28T22:00:00Z"))).toBe("2026-12-29");
    expect(regionalBusinessDate(new Date("2026-12-28T22:00:00Z"), "IE")).toBe("2026-12-28");
    expect(regionalBusinessDate(new Date("2026-07-01T23:30:00Z"), "IE")).toBe("2026-07-02");
  });
});
