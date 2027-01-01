import { describe, expect, it } from "vitest";
import { estimateProactiveShortage } from "@/lib/smart-assistant/proactive-stock-model";

const input = {
  quantity: "5", minimum: "1", daily: "2", leadTimeDays: 7 as number,
  inbounds: [] as { daysUntil: string; quantity: string }[],
};

describe("proactive stockout timeline", () => {
  it("flags stock above the minimum but insufficient before lead time", () => {
    expect(estimateProactiveShortage(input)).toEqual({
      risk: true, firstShortageDays: "2.500", shortfallAtFirst: "9.000",
      peakShortfall: "9.000", endingShortfall: "9.000",
      pendingInHorizon: "0", pendingAfterHorizon: "0", action: "REVIEW_PURCHASE",
    });
  });

  it("does not flag when confirmed dated supply arrives before or exactly at depletion", () => {
    for (const date of ["0", "1.25", "2.5"]) {
      expect(estimateProactiveShortage({ ...input, inbounds: [{ daysUntil: date, quantity: "10" }] })).toMatchObject({
        risk: false, firstShortageDays: null, endingShortfall: "0.000", pendingInHorizon: "10",
      });
    }
    expect(estimateProactiveShortage({ ...input, quantity: "14" })?.risk).toBe(false);
  });

  it("distinguishes an earlier supply gap from an order that covers the final position", () => {
    expect(estimateProactiveShortage({ ...input, inbounds: [{ daysUntil: "5", quantity: "10" }] })).toMatchObject({
      risk: true, firstShortageDays: "2.500", shortfallAtFirst: "5.000",
      peakShortfall: "5.000", endingShortfall: "0.000",
      pendingInHorizon: "10", action: "EXPEDITE",
    });
    expect(estimateProactiveShortage({ ...input, inbounds: [{ daysUntil: "8", quantity: "10" }] })).toMatchObject({
      risk: true, endingShortfall: "9.000", pendingInHorizon: "0", pendingAfterHorizon: "10",
      action: "REVIEW_PURCHASE",
    });
  });

  it("uses all arrivals sequentially without double-counting confirmed supply", () => {
    expect(estimateProactiveShortage({
      ...input,
      inbounds: [{ daysUntil: "4", quantity: "2" }, { daysUntil: "1", quantity: "1" }, { daysUntil: "1", quantity: "1" }],
    })).toMatchObject({
      risk: true, firstShortageDays: "3.500", shortfallAtFirst: "1.000",
      peakShortfall: "5.000", endingShortfall: "5.000",
      pendingInHorizon: "4", action: "REVIEW_PURCHASE",
    });
  });

  it("keeps fractional quantity and lead-boundary calculations in Decimal", () => {
    expect(estimateProactiveShortage({
      quantity: "0.333", minimum: "0.100", daily: "0.111", leadTimeDays: 3,
      inbounds: [],
    })?.risk).toBe(false);
    expect(estimateProactiveShortage({
      quantity: "0.333", minimum: "0.100", daily: "0.111", leadTimeDays: 4,
      inbounds: [{ daysUntil: "4", quantity: "0.111" }],
    })).toMatchObject({ risk: true, firstShortageDays: "3.000", peakShortfall: "0.111", endingShortfall: "0.000" });
  });

  it.each([
    { minimum: "5" }, { minimum: "-1" }, { quantity: "0" }, { quantity: "NaN" },
    { daily: "Infinity" }, { daily: "0" }, { daily: "-2" }, { leadTimeDays: 0 },
    { leadTimeDays: 31 }, { leadTimeDays: 1.5 },
    { inbounds: [{ daysUntil: "-1", quantity: "1" }] },
    { inbounds: [{ daysUntil: "1", quantity: "0" }] },
    { inbounds: [{ daysUntil: "NaN", quantity: "1" }] },
  ])("fails closed on ineligible or malformed inputs %j", patch => {
    expect(estimateProactiveShortage({ ...input, ...patch })).toBeNull();
  });
});

it("keeps absence, explicit invalid input and operator-provided lead distinct", async () => {
  const { readProactiveLead } = await import("@/lib/smart-assistant/proactive-stock-model");
  expect(readProactiveLead(undefined)).toBeUndefined();
  expect(readProactiveLead("7")).toBe(7);
  expect(readProactiveLead(30)).toBe(30);
  expect(readProactiveLead(["7", "8"])).toBeNaN();
  expect(readProactiveLead(null)).toBeNaN();
  expect(readProactiveLead("1.5")).toBeNaN();
});
