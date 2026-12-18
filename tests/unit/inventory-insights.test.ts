import { describe, expect, it } from "vitest";
import { inventoryInsight } from "../../src/lib/inventory-insights";

const input = { quantity: "3", minStock: "5", inventoryValue: null, unit: "PIECE", sold7: "7", sold30: "30", sold60: "60", sold90: "90", historyDays: 90 };
describe("evidence-based inventory analysis", () => {
  it("keeps missing supply/cost/history unknown instead of inventing an order", () => {
    expect(inventoryInsight(input)).toMatchObject({ daily30: "1", coverDays: "3", inventoryValue: null, recommendedQuantity: null, recommendationReason: "MISSING_SUPPLY_DATA" });
    expect(inventoryInsight({ ...input, historyDays: 7 })).toMatchObject({ daily30: null, coverDays: null, recommendedQuantity: null, recommendationReason: "INSUFFICIENT_HISTORY" });
  });
  it("deducts pending orders, applies lead-time/safety/minimum and rounds up by base unit", () => {
    expect(inventoryInsight({ ...input, leadTimeDays: 10, safetyStock: "2", pendingOrderQuantity: "4" }).recommendedQuantity).toBe("5");
    expect(inventoryInsight({ ...input, unit: "KG", quantity: "0", minStock: "0", sold7: "0.1", sold30: "0.333", sold60: "0.333", sold90: "0.333", leadTimeDays: 1, safetyStock: "0", pendingOrderQuantity: "0" }).recommendedQuantity).toBe("0.012");
  });
  it("separates dormant inventory from short history and zero demand from infinite cover", () => {
    const quiet = { ...input, sold7: "0", sold30: "0", sold60: "0", sold90: "0" };
    expect(inventoryInsight(quiet)).toMatchObject({ dormantDays: 90, coverDays: null });
    expect(inventoryInsight({ ...quiet, historyDays: 45 }).dormantDays).toBe(30);
    expect(inventoryInsight({ ...quiet, historyDays: 10 }).dormantDays).toBeNull();
  });
  it("rejects negative/inconsistent demand instead of hiding corrupt returns", () => {
    expect(() => inventoryInsight({ ...input, sold30: "-1" })).toThrow("INVENTORY_INSIGHT_INVALID_DATA");
    expect(() => inventoryInsight({ ...input, sold7: "40" })).toThrow("INVENTORY_INSIGHT_INVALID_DATA");
  });
});
