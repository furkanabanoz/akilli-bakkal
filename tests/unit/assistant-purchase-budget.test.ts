import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prices: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/inventory-insights-query", () => ({
  getInventoryInsights: vi.fn(),
}));
vi.mock("@/lib/supplier-prices", () => ({
  getSupplierPrices: mocks.prices,
}));

import { estimatePurchasePlan, coordinatePurchasePlans } from "@/lib/smart-assistant/purchasing";

const now = new Date("2026-12-25T12:00:00Z");

function price(productId: string, netUnitCost: string) {
  return {
    productId,
    netUnitCost,
    supplierId: "supplier-1",
    supplierName: "Test supplier",
    vatRate: "20",
    recordedAt: now,
  };
}

const candidate = (productId: string) => ({
  productId,
  quantity: "1",
});

describe("Assistant purchase budget allocation", () => {
  beforeEach(() => mocks.prices.mockReset());

  it.each(["0", "invalid", "NaN", "-10"])(
    "selects a valid alternative after invalid price %s", async cost => {
      mocks.prices.mockResolvedValue([
        price("a", cost),
        { ...price("a", "10"), supplierId: "alternative" },
      ]);
      const r = await estimatePurchasePlan(
        "store", [candidate("a")], "100", now
      );
      expect(r.lines[0].fits).toBe(true);
      expect(r.lines[0].price?.supplierId).toBe("alternative");
      expect(r.lines[0].estimated?.toString()).toBe("10");
    }
  );

  it("blocks positive costs with zero budget", async () => {
    mocks.prices.mockResolvedValue([price("a", "10")]);
    const r = await estimatePurchasePlan("store", [candidate("a")], "0", now);
    expect(r.lines[0].fits).toBe(false);
    expect(r.groups).toHaveLength(0);
  });

  it("blocks tiny costs rounded to zero", async () => {
    mocks.prices.mockResolvedValue([price("a", "0.001")]);
    const r = await estimatePurchasePlan("store", [candidate("a")], "0", now);
    expect(r.lines[0].estimated?.toString()).toBe("0");
    expect(r.lines[0].budgetCost?.toString()).toBe("0.01");
    expect(r.lines[0].fits).toBe(false);
  });

  it("accepts an exact conservative budget", async () => {
    mocks.prices.mockResolvedValue([price("a", "10")]);
    const r = await estimatePurchasePlan("store", [candidate("a")], "10.01", now);
    expect(r.lines[0].fits).toBe(true);
    expect(r.remainingBudget?.toString()).toBe("0");
  });

  it("does not exceed the cumulative budget", async () => {
    mocks.prices.mockResolvedValue([price("a", "10"), price("b", "10")]);
    const r = await estimatePurchasePlan("store",
      [candidate("a"), candidate("b")], "20", now);
    expect(r.lines.map(line => line.fits)).toEqual([true, false]);
    expect(r.remainingBudget?.toString()).toBe("9.99");
  });

  it("separates estimated and allocated costs", async () => {
    mocks.prices.mockResolvedValue([price("a", "10")]);
    const r = await estimatePurchasePlan("store", [candidate("a")], "15", now);
    expect(r.total.toString()).toBe("10");
    expect(r.remainingBudget?.toString()).toBe("4.99");
  });

  it("excludes products without known prices", async () => {
    mocks.prices.mockResolvedValue([]);
    const r = await estimatePurchasePlan("store", [candidate("a")], "100", now);
    expect(r.lines[0].fits).toBe(false);
    expect(r.remainingBudget?.toString()).toBe("100");
  });

  it("preserves unlimited preview mode", async () => {
    mocks.prices.mockResolvedValue([price("a", "10")]);
    const r = await estimatePurchasePlan("store", [candidate("a")], null, now);
    expect(r.lines[0].fits).toBe(true);
    expect(r.remainingBudget).toBeNull();
  });

  it("rounds VAT inclusive limits upward", async () => {
    mocks.prices.mockResolvedValue([price("a", "10")]);
    const r = await estimatePurchasePlan("store", [candidate("a")], "100", now);
    expect(r.lines[0].gross?.toString()).toBe("12.02");
  });


  it.each(["invalid", "NaN", "Infinity", "-10", "-0.0000001", "0"])(
    "rejects invalid unit cost %s", async cost => {
      mocks.prices.mockResolvedValue([price("a", cost)]);
      const r = await estimatePurchasePlan("store", [candidate("a")], "100", now);
      expect(r.lines[0].fits).toBe(false);
      expect(r.lines[0].budgetCost).toBeNull();
      expect(r.groups).toHaveLength(0);
    }
  );

  it.each(["invalid", "NaN", "Infinity", "-1", "0", "0.0001", "100000000"])(
    "rejects invalid quantity %s", async quantity => {
      mocks.prices.mockResolvedValue([price("a", "10")]);
      const r = await estimatePurchasePlan("store",
        [{ productId: "a", quantity }], "100", now);
      expect(r.lines[0].fits).toBe(false);
      expect(r.lines[0].budgetCost).toBeNull();
    }
  );

  it.each(["invalid", "NaN", "Infinity", "-1", "101"])(
    "does not calculate gross cost with invalid VAT %s", async vatRate => {
      mocks.prices.mockResolvedValue([{ ...price("a", "10"), vatRate }]);
      const r = await estimatePurchasePlan("store", [candidate("a")], "100", now);
      expect(r.lines[0].gross).toBeNull();
      expect(r.lines[0].budgetCost?.toString()).toBe("10.01");
    }
  );


  it.each([
    "invalid", "NaN", "Infinity", "-Infinity",
    "-1", "10000000000", "10.001", ""
  ])("blocks invalid budget %s", async budget => {
    mocks.prices.mockResolvedValue([price("a", "10")]);

    const r = await estimatePurchasePlan(
      "store", [candidate("a")], budget, now
    );

    expect(r.lines[0].fits).toBe(false);
    expect(r.total.toString()).toBe("0");
    expect(r.remainingBudget).toBeNull();
    expect(r.groups).toHaveLength(0);
  });
});


describe("Purchase coordination regression", () => {
  it("cannot revive a plan with an invalid budget", async () => {
    mocks.prices.mockResolvedValue([price("a", "10")]);
    const plan = await estimatePurchasePlan(
      "store", [candidate("a")], "-1", now
    );
    expect(plan.invalidBudget).toBe(true);
    const options = coordinatePurchasePlans([], plan, null, null, 7);
    expect(options.every(o => o.ids.length === 0)).toBe(true);
  });

  it("excludes duplicate products across the complete plan", async () => {
    const ids = ["a", ...Array.from({ length: 8 }, (_, i) => "p" + i), "a"];
    mocks.prices.mockResolvedValue(ids.map(id => price(id, "10")));
    const plan = await estimatePurchasePlan(
      "store", ids.map(candidate), null, now
    );
    const options = coordinatePurchasePlans([], plan, null, null, 7);
    expect(options.every(o => !o.ids.includes("a"))).toBe(true);
    expect(options[1].ids).toHaveLength(8);
  });
});
