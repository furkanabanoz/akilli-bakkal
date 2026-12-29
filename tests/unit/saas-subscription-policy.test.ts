import { describe, expect, it } from "vitest";
import { subscriptionAccess, type SubscriptionWindow } from "../../src/lib/saas/subscription-policy";

const end = new Date("2027-01-15T00:00:00Z");
const grace = new Date("2027-01-22T00:00:00Z");
const before = new Date(end.getTime() - 1);
const window: SubscriptionWindow = { state: "ACTIVE", accessUntil: end, graceUntil: grace };
describe("SaaS subscription access", () => {
  it("allows paid access and grace, but not after the exact grace boundary", () => {
    expect(subscriptionAccess(window, before)).toBe("FULL");
    expect(subscriptionAccess(window, end)).toBe("FULL");
    expect(subscriptionAccess(window, grace)).toBe("READ_ONLY");
  });
  it("does not grant grace to trials or canceled renewals", () => {
    for (const state of ["TRIAL", "CANCELED"] as const) {
      expect(subscriptionAccess({ ...window, state }, before)).toBe("FULL");
      expect(subscriptionAccess({ ...window, state }, end)).toBe("READ_ONLY");
    }
  });
  it("allows past due grace but never suspended access", () => {
    expect(subscriptionAccess({ ...window, state: "PAST_DUE" }, end)).toBe("FULL");
    expect(subscriptionAccess({ ...window, state: "SUSPENDED" }, before)).toBe("READ_ONLY");
  });
  it("fails closed for invalid dates and grace preceding expiry", () => {
    expect(subscriptionAccess(window, new Date(NaN))).toBe("READ_ONLY");
    expect(subscriptionAccess({ ...window, graceUntil: before }, before)).toBe("READ_ONLY");
    expect(subscriptionAccess({ ...window, accessUntil: new Date(NaN) }, before)).toBe("READ_ONLY");
  });
  it("uses the paid expiry when grace is absent", () => {
    expect(subscriptionAccess({ ...window, graceUntil: null }, end)).toBe("READ_ONLY");
  });
});
