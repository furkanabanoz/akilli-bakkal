import { describe, expect, it } from "vitest";
import { estimateReplenishment } from "@/lib/smart-assistant/eoq";

describe("replenishment assumptions", () => {
  const input = {
    dailyDemand: "10",
    dailyStandardDeviation: "2",
    unitCost: "20",
    leadTimeDays: 4,
    piece: true,
  };

  it("annualizes demand and rounds expected stock requirements up", () => {
    expect(estimateReplenishment(input)).toEqual({ economicOrder: "428", safetyStock: "7" });
    expect(estimateReplenishment({ ...input, piece: false })).toEqual({
      economicOrder: "427.201", safetyStock: "6.58",
    });
  });

  it("does not substitute missing cost or lead time", () => {
    expect(estimateReplenishment({ ...input, unitCost: null })).toEqual({
      economicOrder: null, safetyStock: "7",
    });
    expect(estimateReplenishment({ ...input, leadTimeDays: undefined })).toEqual({
      economicOrder: "428", safetyStock: null,
    });
  });
});
