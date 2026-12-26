import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { combineCashFlowScenario } from "@/lib/smart-assistant/cash-flow-scenarios";
import { forecastFlowHorizon } from "@/lib/smart-assistant/forecast";

describe("combined cash flow scenarios", () => {
  const input = {
    operating: { low: "-20", value: "30", high: "80" },
    available: new Decimal(1000),
    outgoing: new Decimal(600),
    incoming: new Decimal(90),
    projectedExpense: new Decimal(200),
    incomplete: false,
  };

  it("uses each reliable liability once, with differing cash activity and collection assumptions", () => {
    expect(combineCashFlowScenario(input)).toEqual({
      low: new Decimal(180),
      base: new Decimal(275),
      high: new Decimal(370),
    });
  });

  it("does not turn missing coverage into zero obligations", () => {
    expect(combineCashFlowScenario({ ...input, incomplete: true })).toBeNull();
    expect(combineCashFlowScenario({ ...input, projectedExpense: null })).toBeNull();
    expect(combineCashFlowScenario({ ...input, operating: null })).toBeNull();
  });

  it("shifts the historical model and validation to tomorrow rather than adding today's flow again", () => {
    const values = Array.from({ length: 56 }, (_, index) => String(index % 7 + 1));
    expect(forecastFlowHorizon(values, 15)).toMatchObject({ value: "57.00", error: "0.00" });
    expect(forecastFlowHorizon(values, 15, 1)).toMatchObject({ value: "58.00", error: "0.00" });
  });
});


it("preserves a cash deficit rather than clamping it to zero", () => {
  const result = combineCashFlowScenario({ operating: { low: "-10", value: "0", high: "10" }, available: new Decimal("10"), outgoing: new Decimal("20"), incoming: new Decimal("0"), projectedExpense: new Decimal("5"), incomplete: false });
  expect(result).toEqual({ low: new Decimal("-25"), base: new Decimal("-15"), high: new Decimal("-5") });
});

it("rejects invalid cash scenario inputs rather than publishing misleading totals", () => {
  const input = { operating: { low: "0", value: "1", high: "2" }, available: new Decimal(100), outgoing: new Decimal(0), incoming: new Decimal(0), projectedExpense: new Decimal(0), incomplete: false };
  expect(combineCashFlowScenario({ ...input, outgoing: new Decimal(-1) })).toBeNull();
  expect(combineCashFlowScenario({ ...input, available: new Decimal(NaN) })).toBeNull();
  expect(combineCashFlowScenario({ ...input, operating: { low: "3", value: "1", high: "2" } })).toBeNull();
  expect(combineCashFlowScenario({ ...input, operating: { low: "bad", value: "1", high: "2" } })).toBeNull();
});
