import { describe, expect, it } from "vitest";
import { queryPage, queryText, storeFilter, storeWhere, quotaState, auditActionLabel } from "@/lib/saas/platform-tools";
describe("Platform operator query and usage helpers",()=>{
  it("bounds untrusted input and uses safe filters",()=>{
    expect(queryText(["first","second"])).toBe("");
    expect(queryText("x".repeat(150))).toHaveLength(100);
    expect(queryPage("99999")).toBe(1000);
    expect(queryPage("-1")).toBe(1);
    expect(queryPage(["2"])).toBe(1);
    expect(storeFilter("invalid")).toBe("all");
    const now=new Date("2026-12-30T00:00:00Z");
    expect(storeWhere("shop","due",now)).toEqual({AND:[{OR:[{name:{contains:"shop",mode:"insensitive"}},{id:"shop"}]},{saasSubscription:{is:{state:{not:"SUSPENDED"},accessUntil:{lte:new Date("2027-01-06T00:00:00Z")}}}}]});
    expect(storeWhere("","legacy",now)).toEqual({AND:[{saasLegacyAccess:true,saasSubscription:null}]});
    expect(storeWhere("","all",now)).toEqual({});
  });
  it("reports quota thresholds without claiming unlimited for finite plans",()=>{
    expect(quotaState(10,null)).toMatchObject({percent:null,level:"normal"});
    expect(quotaState(79,100).level).toBe("normal");
    expect(quotaState(80,100).level).toBe("near");
    expect(quotaState(101,100)).toMatchObject({percent:101,level:"full"});
    expect(auditActionLabel("BANK_PAYMENT")).toBe("Banka tahsilatı kaydedildi");
    expect(auditActionLabel("UNKNOWN_ACTION")).toBe("UNKNOWN_ACTION");
  });
});
