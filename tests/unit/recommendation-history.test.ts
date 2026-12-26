import { describe, expect, it } from "vitest";
import {
  compareRecommendationObservation, parseRecommendationDecisionSnapshot, readRecommendationDecision, recommendationTitle,
} from "../../src/lib/smart-assistant/recommendation-history";

describe("recommendation decisions", () => {
  const now = new Date("2026-12-25T13:00:00Z");

  it.each(["1", "3", "7"])("allows a %s-day deferral", days => {
    const form = new FormData();
    form.set("status", "SNOOZED");
    form.set("snoozeDays", days);
    expect(readRecommendationDecision(form, now)?.expiresAt).toEqual(new Date(+now + Number(days) * 86_400_000));
  });

  it("rejects unsupported statuses and periods", () => {
    const form = new FormData();
    form.set("status", "SNOOZED");
    form.set("snoozeDays", "30");
    expect(readRecommendationDecision(form, now)).toBeNull();
    form.set("status", "OTHER");
    expect(readRecommendationDecision(form, now)).toBeNull();
  });

  it("retains a bounded, trimmed reason only for dismissal", () => {
    const form = new FormData();
    form.set("status", "DISMISSED");
    form.set("dismissalReason", "  Tedarikçi ile görüşüldü.  ");
    expect(readRecommendationDecision(form, now)?.dismissalReason).toBe("Tedarikçi ile görüşüldü.");
    form.set("dismissalReason", "x".repeat(241));
    expect(readRecommendationDecision(form, now)).toBeNull();
    form.set("status", "ACCEPTED");
    expect(readRecommendationDecision(form, now)?.dismissalReason).toBeNull();
  });

  it.each(["READ", "DISMISSED", "ACCEPTED"])("keeps %s durable without an expiry", status => {
    const form = new FormData();
    form.set("status", status);
    expect(readRecommendationDecision(form, now)).toMatchObject({ status, expiresAt: null });
  });

  it("keeps only snoozed decisions expiring", () => {
    const form = new FormData();
    form.set("status", "SNOOZED");
    form.set("snoozeDays", "1");
    expect(readRecommendationDecision(form, now)?.expiresAt).toEqual(new Date(+now + 86_400_000));
  });

  it("reads only valid historical snapshots and resolves period-specific reminder titles", () => {
    const snapshot = {
      fingerprint: "profit:low-margin:7", status: "DISMISSED", title: "Düşük brüt marjı inceleyin",
      reason: "Marj eşik altında.", impact: null, dismissalReason: "Önceden incelendi.",
    };
    expect(parseRecommendationDecisionSnapshot(JSON.stringify(snapshot))).toEqual(snapshot);
    expect(parseRecommendationDecisionSnapshot('{"status":"UNSUPPORTED"}')).toBeNull();
    expect(parseRecommendationDecisionSnapshot("{")).toBeNull();
    expect(recommendationTitle(snapshot.fingerprint)).toBe(snapshot.title);
  });

  it("distinguishes cleared, missing, and changed evidence without treating expired periods as resolved", () => {
    const currentRange = { from: new Date("2026-12-25T00:00:00Z"), to: now };
    const past = { fingerprint: "cash:count-difference:today", evidence: 42, range: { from: +currentRange.from, to: +now - 1000 } };
    expect(compareRecommendationObservation(past, "today", currentRange, 42, false)).toBe("same-evidence");
    expect(compareRecommendationObservation(past, "today", currentRange, 43, false)).toBe("changed-evidence");
    expect(compareRecommendationObservation(past, "today", currentRange, undefined, true)).toBe("resolved");
    expect(compareRecommendationObservation(past, "today", currentRange, undefined, false)).toBe("unverified");
    expect(compareRecommendationObservation(past, "today", { ...currentRange, from: new Date(+currentRange.from + 1) }, undefined, true)).toBe("different-scope");
    expect(compareRecommendationObservation({ fingerprint: "cash:count-difference:today" }, "today", currentRange, undefined, true)).toBe("different-scope");
    expect(compareRecommendationObservation({ fingerprint: "purchase:late" }, "today", currentRange, undefined, true)).toBe("resolved");
  });
});
