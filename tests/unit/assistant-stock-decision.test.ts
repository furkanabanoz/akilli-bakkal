import { describe, expect, it } from "vitest";
import { calculateStockDecision } from "@/lib/smart-assistant/stock-decision";

const base = {
  quantity: "10",
  minimum: "5",
  dailyDemand: "2",
  pendingInHorizon: "0",
  leadTimeDays: 7,
  safetyStock: "3",
  unit: "PIECE",
};

describe("Shared assistant stock decision", () => {
  it("calculates demand, target and purchase requirement", () => {
    expect(calculateStockDecision(base)).toMatchObject({
      dailyDemand: "2",
      coverDays: "5",
      targetStock: "17",
      stockPosition: "10",
      recommendedQuantity: "7",
      critical: true,
    });
  });

  it("respects minimum stock", () => {
    expect(calculateStockDecision({
      ...base, minimum: "25",
    })?.recommendedQuantity).toBe("15");
  });

  it("deducts pending orders", () => {
    expect(calculateStockDecision({
      ...base, pendingInHorizon: "4",
    })?.recommendedQuantity).toBe("3");
  });

  it("avoids duplicate purchasing", () => {
    expect(calculateStockDecision({
      ...base, pendingInHorizon: "7",
    })).toMatchObject({
      recommendedQuantity: "0",
      pendingCoversTarget: true,
    });
  });

  it("does not recommend purchases for excess stock", () => {
    expect(calculateStockDecision({
      ...base, quantity: "100",
    })).toMatchObject({
      recommendedQuantity: "0",
      critical: false,
    });
  });

  it("recognizes stockouts", () => {
    expect(calculateStockDecision({
      ...base, quantity: "0",
    })).toMatchObject({
      outOfStock: true,
      critical: true,
      recommendedQuantity: "17",
    });
  });

  it("does not invent unknown demand", () => {
    expect(calculateStockDecision({
      ...base, dailyDemand: null,
    })).toMatchObject({
      targetStock: null,
      recommendedQuantity: null,
      coverDays: null,
    });
  });

  it("handles verified zero demand", () => {
    expect(calculateStockDecision({
      ...base, dailyDemand: "0", quantity: "2",
    })).toMatchObject({
      targetStock: "5",
      recommendedQuantity: "3",
      coverDays: null,
    });
  });

  it("rounds pieces upward", () => {
    expect(calculateStockDecision({
      ...base, dailyDemand: "2.1",
    })?.recommendedQuantity).toBe("8");
  });

  it("rounds fractional units upward", () => {
    expect(calculateStockDecision({
      ...base, unit: "KG", dailyDemand: "2.0001",
    })?.recommendedQuantity).toBe("7.001");
  });

  it("requires lead time", () => {
    expect(calculateStockDecision({
      ...base, leadTimeDays: undefined,
    })?.recommendedQuantity).toBeNull();
  });

  it("requires safety stock", () => {
    expect(calculateStockDecision({
      ...base, safetyStock: undefined,
    })?.recommendedQuantity).toBeNull();
  });

  it("accepts zero lead time", () => {
    expect(calculateStockDecision({
      ...base, leadTimeDays: 0,
    })?.targetStock).toBe("5");
  });

  it.each([-1, 366, 1.5, NaN, Infinity])(
    "rejects invalid lead time %s", leadTimeDays => {
      expect(calculateStockDecision({
        ...base, leadTimeDays,
      })).toBeNull();
    },
  );

  it.each(["-1", "NaN", "Infinity", "invalid"])(
    "rejects invalid demand %s", dailyDemand => {
      expect(calculateStockDecision({
        ...base, dailyDemand,
      })).toBeNull();
    },
  );

  it.each(["quantity", "minimum", "pendingInHorizon"] as const)(
    "rejects negative %s", field => {
      expect(calculateStockDecision({
        ...base, [field]: "-1",
      })).toBeNull();
    },
  );
});
