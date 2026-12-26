import Decimal from "decimal.js";
import { expect, it } from "vitest";
import { profitBridge } from "@/lib/smart-assistant/profit-bridge";

it("reconciles volume, price, cost, returns and non-item adjustments to the ledger delta", () => {
  const before = [{ id: "sku", salesQuantity: "2", salesNet: "20", salesCost: "12", salesUnit: "PIECE", returnProfit: "0", unknownCostCount: 0 }];
  const after = [{ ...before[0], salesQuantity: "3", salesNet: "36", salesCost: "21", returnProfit: "-2" }];
  const result = profitBridge(before, after, new Decimal("4.99"));
  expect(result.volume.toString()).toBe("4");
  expect(result.price.toString()).toBe("6");
  expect(result.cost.toString()).toBe("-3");
  expect(result.returns.toString()).toBe("-2");
  expect(result.residual.toString()).toBe("-0.01");
});


it("keeps new and discontinued product profit in the volume bridge", () => {
  const row = { id: "old", salesQuantity: "2", salesNet: "20", salesCost: "12", salesUnit: "PIECE", returnProfit: "0", unknownCostCount: 0 };
  const result = profitBridge([row], [{ ...row, id: "new", salesNet: "25" }], new Decimal("5"));
  expect(result.volume.toString()).toBe("5");
  expect(result.residual.toString()).toBe("0");
});

it("does not invent a cost attribution for unknown cost or changed units", () => {
  const row = { id: "sku", salesQuantity: "2", salesNet: "20", salesCost: "12", salesUnit: "PIECE", returnProfit: "0", unknownCostCount: 0 };
  for (const after of [{ ...row, unknownCostCount: 1 }, { ...row, salesUnit: "KG" }]) {
    const result = profitBridge([row], [after], new Decimal("3.21"));
    expect(result.volume.plus(result.price).plus(result.cost).plus(result.returns).toString()).toBe("0");
    expect(result.residual.toString()).toBe("3.21");
  }
});
