import { describe, expect, it } from "vitest";
import { assistantHealth } from "../../src/lib/smart-assistant/health";
const base = { activeProducts: 0, criticalProducts: 0, netSales: "0", grossProfit: null, cash: null, debtors: 0, exceededCredit: 0 };
describe("assistant health coverage", () => {
  it("scores only supplied operational ratios", () => {
    const result = assistantHealth({ ...base, cashCoverage: { available: "50", obligations: "100" }, supplierCoverage: { overdue: "20", dueWithin30: "100" }, capitalCoverage: { total: "100", excess: "30" } });
    expect(result.signals.map(s => s.score)).toEqual([null, null, 50, null, null, 80, 70, null]);
    expect(result).toMatchObject({ coverage: 3, coveredWeight: 38, overall: 67 });
  });
  it("does not score missing or invalid denominators", () => {
    expect(assistantHealth({ ...base, cashCoverage: { available: "50", obligations: "0" }, supplierCoverage: { overdue: "NaN", dueWithin30: "100" }, capitalCoverage: { total: "0", excess: "0" } })).toMatchObject({ coverage: 0, overall: null });
  });
});
