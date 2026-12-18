import { expect, it } from "vitest";
import { saleProfitabilityWarnings } from "../../src/lib/sale-profitability";

it("evaluates discounted VAT-inclusive lines and never treats unknown cost as zero", () => {
  expect(saleProfitabilityWarnings([
    { productId: "unknown", lineTotal: "120", vatRate: "20", costAmount: null },
    { productId: "loss", lineTotal: "108", vatRate: "20", costAmount: "100" },
    { productId: "low", lineTotal: "120", vatRate: "20", costAmount: "90.01" },
    { productId: "threshold", lineTotal: "120", vatRate: "20", costAmount: "90" },
  ])).toEqual([
    { productId: "unknown", reason: "UNKNOWN_COST" },
    { productId: "loss", reason: "BELOW_COST" },
    { productId: "low", reason: "LOW_MARGIN" },
  ]);
});
