import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { prisma } from "@/lib/prisma";
import {
  getProductProfitability,
  getProductMarginReview,
  summarizeCategoryProfitability,
} from "@/lib/smart-assistant/profitability";
import { getFinancialSalesTotals } from "@/lib/accounting/report-totals";

const from = new Date("2026-12-01T00:00:00Z");
const to = new Date("2027-01-01T00:00:00Z");

async function fixture() {
  const store = await prisma.store.create({
    data: { name: `Profit ${randomUUID()}` },
  });
  const user = await prisma.user.create({
    data: {
      storeId: store.id,
      name: "Synthetic owner",
      email: `${randomUUID()}@profit.invalid`,
      passwordHash: "test-only",
      role: "OWNER",
    },
  });
  const product = await prisma.product.create({
    data: {
      storeId: store.id,
      name: "Profit test product",
      salePrice: "120",
      unit: "PIECE",
      vatRate: "20",
    },
  });
  return { store, user, product };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function sale(
  f: Fixture,
  cost: string | null = "60",
  date = "2026-12-10T12:00:00Z",
) {
  return prisma.sale.create({
    data: {
      storeId: f.store.id,
      userId: f.user.id,
      paymentMethod: "CASH",
      total: "120",
      createdAt: new Date(date),
      status: "COMPLETED",
      items: {
        create: {
          productId: f.product.id,
          productName: f.product.name,
          unit: "PIECE",
          quantity: "1",
          unitPrice: "120",
          lineTotal: "120",
          vatRate: "20",
          costAmount: cost,
        },
      },
    },
    include: { items: true },
  });
}

async function refund(
  f: Fixture,
  s: Awaited<ReturnType<typeof sale>>,
) {
  return prisma.saleReturn.create({
    data: {
      storeId: f.store.id,
      userId: f.user.id,
      saleId: s.id,
      type: "RETURN",
      method: "CASH",
      total: "120",
      createdAt: new Date("2026-12-15T12:00:00Z"),
      items: {
        create: {
          saleItemId: s.items[0].id,
          productName: f.product.name,
          quantity: "1",
          lineTotal: "120",
          costAmount: "60",
        },
      },
    },
  });
}

afterAll(async () => { await prisma.$disconnect(); });

describe("PostgreSQL assistant profitability", () => {
  it("calculates net revenue, historical cost and margin", async () => {
    const f = await fixture();
    await sale(f);
    const rows = await getProductProfitability(f.store.id, from, to);
    expect(rows).toHaveLength(1);
    expect(rows[0].revenue.toString()).toBe("100");
    expect(rows[0].grossProfit?.toString()).toBe("40");
    expect(rows[0].marginPercent?.toString()).toBe("40");
    const financial = await prisma.$transaction(tx =>
      getFinancialSalesTotals(tx, f.store.id, from, to));
    expect(rows[0].revenue.eq(financial.netSales)).toBe(true);
    expect(rows[0].grossProfit?.eq(financial.grossProfit)).toBe(true);
  });

  it("does not invent missing costs", async () => {
    const f = await fixture();
    await sale(f, null);
    const rows = await getProductMarginReview(f.store.id, from, to);
    expect(rows).toHaveLength(1);
    expect(rows[0].grossProfit).toBeNull();
    expect(rows[0].marginPercent).toBeNull();
    expect(rows[0].unknownCostCount).toBe(1);
    expect(summarizeCategoryProfitability(rows)[0].grossProfit).toBeNull();
  });

  it("includes loss-making products", async () => {
    const f = await fixture();
    await sale(f, "130");
    const rows = await getProductMarginReview(f.store.id, from, to);
    expect(rows).toHaveLength(1);
    expect(rows[0].grossProfit?.toString()).toBe("-30");
    expect(rows[0].marginPercent?.toString()).toBe("-30");
  });

  it("nets full refunds without dividing by zero", async () => {
    const f = await fixture();
    await refund(f, await sale(f));
    const rows = await getProductProfitability(f.store.id, from, to);
    expect(rows).toHaveLength(1);
    expect(rows[0].revenue.toString()).toBe("0");
    expect(rows[0].grossProfit?.toString()).toBe("0");
    expect(rows[0].marginPercent).toBeNull();
  });

  it("recognizes prior-period sale refunds in the refund period", async () => {
    const f = await fixture();
    await refund(f, await sale(f, "60", "2026-11-15T12:00:00Z"));
    const rows = await getProductMarginReview(f.store.id, from, to);
    expect(rows).toHaveLength(1);
    expect(rows[0].revenue.toString()).toBe("-100");
    expect(rows[0].grossProfit?.toString()).toBe("-40");
    expect(rows[0].marginPercent).toBeNull();
  });

  it("isolates stores and excludes records outside the period", async () => {
    const f = await fixture();
    const other = await fixture();
    await sale(f);
    await sale(other);
    await sale(f, "60", to.toISOString());
    const rows = await getProductProfitability(f.store.id, from, to);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(f.product.id);
    expect(rows[0].revenue.toString()).toBe("100");
  });
});


describe("PostgreSQL supplier cost comparison", () => {
  const asOf = new Date("2026-12-25T12:00:00Z");
  const since = new Date("2026-10-01T00:00:00Z");

  async function setup() {
    const f = await fixture();
    const supplier = await prisma.supplier.create({
      data: { storeId: f.store.id, name: "Cost supplier" },
    });

    async function purchase(
      cost: string,
      date: string,
      supplierId = supplier.id,
    ) {
      return prisma.purchase.create({
        data: {
          storeId: f.store.id,
          supplierId,
          userId: f.user.id,
          total: cost,
          createdAt: new Date(date),
          items: {
            create: {
              productId: f.product.id,
              productName: f.product.name,
              unit: "PIECE",
              quantity: "1",
              unitCost: cost,
              netAmount: cost,
              lineTotal: cost,
              vatRate: "20",
            },
          },
        },
      });
    }

    return { ...f, supplier, purchase };
  }

  it("compares against the preceding price outside the recent window", async () => {
    const f = await setup();
    await f.purchase("20", "2026-09-01T12:00:00Z");
    await f.purchase("25", "2026-12-01T12:00:00Z");

    const { getSupplierPrices } = await import("@/lib/supplier-prices");
    const rows = await getSupplierPrices(
      f.store.id, [f.product.id], since, asOf
    );

    expect(rows).toHaveLength(1);
    expect(Number(rows[0].previousNetUnitCost)).toBe(20);
    expect(Number(rows[0].netUnitCost)).toBe(25);
    expect(Number(rows[0].costChangeAmount)).toBe(5);
    expect(Number(rows[0].costChangePercent)).toBe(25);
    expect(rows[0].costChanged).toBe(true);
  });

  it("excludes future purchase records", async () => {
    const f = await setup();
    await f.purchase("20", "2026-12-01T12:00:00Z");
    await f.purchase("99", "2027-01-01T12:00:00Z");

    const { getSupplierPrices } = await import("@/lib/supplier-prices");
    const rows = await getSupplierPrices(
      f.store.id, [f.product.id], since, asOf
    );

    expect(rows).toHaveLength(1);
    expect(Number(rows[0].netUnitCost)).toBe(20);
    expect(rows[0].previousNetUnitCost).toBeNull();
    expect(rows[0].costChangePercent).toBeNull();
  });

  it("reports price reductions", async () => {
    const f = await setup();
    await f.purchase("25", "2026-11-01T12:00:00Z");
    await f.purchase("20", "2026-12-01T12:00:00Z");

    const { getSupplierPrices } = await import("@/lib/supplier-prices");
    const rows = await getSupplierPrices(
      f.store.id, [f.product.id], since, asOf
    );

    expect(Number(rows[0].costChangeAmount)).toBe(-5);
    expect(Number(rows[0].costChangePercent)).toBe(-20);
    expect(rows[0].costChanged).toBe(false);
  });

  it("does not invent a percentage when the previous cost is zero", async () => {
    const f = await setup();
    await f.purchase("0", "2026-11-01T12:00:00Z");
    await f.purchase("20", "2026-12-01T12:00:00Z");

    const { getSupplierPrices } = await import("@/lib/supplier-prices");
    const rows = await getSupplierPrices(
      f.store.id, [f.product.id], since, asOf
    );

    expect(Number(rows[0].costChangeAmount)).toBe(20);
    expect(rows[0].costChangePercent).toBeNull();
  });

  it("selects a valid supplier instead of a zero-cost record", async () => {
    const f = await setup();
    const alternative = await prisma.supplier.create({
      data: { storeId: f.store.id, name: "Alternative supplier" },
    });

    await f.purchase("0", "2026-12-01T12:00:00Z");
    await f.purchase("20", "2026-12-01T12:00:00Z", alternative.id);

    const { estimatePurchasePlan } = await import("@/lib/smart-assistant/purchasing");
    const plan = await estimatePurchasePlan(
      f.store.id,
      [{ productId: f.product.id, quantity: "1" }],
      "100",
      asOf
    );

    expect(plan.lines[0].price?.supplierId).toBe(alternative.id);
    expect(plan.lines[0].estimated?.toString()).toBe("20");
    expect(plan.lines[0].fits).toBe(true);
  });
});


describe("PostgreSQL profitability closing regression", () => {
  it("nets cancellation records without double subtraction", async () => {
    const f = await fixture();
    const original = await sale(f);
    const reversal = await refund(f, original);

    await prisma.saleReturn.update({
      where: { id: reversal.id },
      data: { type: "CANCELLATION" },
    });

    await prisma.sale.update({
      where: { id: original.id },
      data: { status: "VOIDED" },
    });

    const rows = await getProductProfitability(f.store.id, from, to);
    expect(rows).toHaveLength(1);
    expect(rows[0].revenue.toString()).toBe("0");
    expect(rows[0].grossProfit?.toString()).toBe("0");
    expect(rows[0].marginPercent).toBeNull();
  });

  it("recognizes cancellation in the reversal period", async () => {
    const f = await fixture();
    const original = await sale(f, "60", "2026-11-15T12:00:00Z");
    const reversal = await refund(f, original);

    await prisma.saleReturn.update({
      where: { id: reversal.id },
      data: { type: "CANCELLATION" },
    });

    await prisma.sale.update({
      where: { id: original.id },
      data: { status: "VOIDED" },
    });

    const rows = await getProductProfitability(f.store.id, from, to);
    expect(rows[0].revenue.toString()).toBe("-100");
    expect(rows[0].grossProfit?.toString()).toBe("-40");
  });

  it("calculates proportional partial returns", async () => {
    const f = await fixture();
    const original = await sale(f);
    const reversal = await refund(f, original);

    await prisma.saleItem.update({
      where: { id: original.items[0].id },
      data: { quantity: "2", unitPrice: "60" },
    });

    await prisma.saleReturn.update({
      where: { id: reversal.id },
      data: { total: "60" },
    });

    await prisma.saleReturnItem.updateMany({
      where: { returnId: reversal.id },
      data: { quantity: "1", lineTotal: "60", costAmount: "30" },
    });

    await prisma.sale.update({
      where: { id: original.id },
      data: { status: "PARTIALLY_RETURNED" },
    });

    const rows = await getProductProfitability(f.store.id, from, to);
    expect(rows[0].revenue.toString()).toBe("50");
    expect(rows[0].grossProfit?.toString()).toBe("20");
    expect(rows[0].marginPercent?.toString()).toBe("40");
  });

  it("does not interpret negative historical cost as profit", async () => {
    const f = await fixture();
    await sale(f, "-60");

    const rows = await getProductProfitability(f.store.id, from, to);
    expect(rows[0].revenue.toString()).toBe("100");
    expect(rows[0].grossProfit).toBeNull();
    expect(rows[0].unknownCostCount).toBe(1);
  });

  it("preserves unknown cost across category aggregation", async () => {
    const f = await fixture();
    await sale(f, "60");
    await sale(f, null);

    const rows = await getProductProfitability(f.store.id, from, to);
    const categories = summarizeCategoryProfitability(rows);

    expect(categories).toHaveLength(1);
    expect(categories[0].revenue.toString()).toBe("200");
    expect(categories[0].grossProfit).toBeNull();
    expect(categories[0].marginPercent).toBeNull();
  });
});

describe("PostgreSQL scoped profitability optimization", () => {
  it("preserves product and category results and excludes another store", async () => {
    const f = await fixture();
    const other = await fixture();
    const category = await prisma.category.create({ data: { storeId: f.store.id, name: "Scoped category" } });
    await prisma.product.update({ where: { id: f.product.id }, data: { categoryId: category.id } });
    await sale(f);
    await sale(other);
    const all = await getProductProfitability(f.store.id, from, to);
    expect(all).toHaveLength(1);
    expect(await getProductProfitability(f.store.id, from, to, "all", { productId: f.product.id })).toEqual(all);
    expect(await getProductProfitability(f.store.id, from, to, "all", { categoryId: category.id })).toEqual(all);
    expect(await getProductProfitability(f.store.id, from, to, "all", { productId: other.product.id })).toEqual([]);
    expect(await getProductProfitability(other.store.id, from, to, "all", { categoryId: category.id })).toEqual([]);
  });
});


describe("PostgreSQL financial return integrity", () => {
  it("does not attribute a foreign sale item to a legacy refund", async () => {
    const f = await fixture();
    const other = await fixture();
    const own = await sale(f);
    const foreign = await sale(other);
    const r = await refund(f, own);
    await prisma.saleReturnItem.updateMany({
      where: { returnId: r.id },
      data: { saleItemId: foreign.items[0].id },
    });
    const totals = await prisma.$transaction(tx =>
      getFinancialSalesTotals(tx, f.store.id, from, to));
    const products = await getProductProfitability(f.store.id, from, to);
    expect(totals.netSales.toString()).toBe("100");
    expect(totals.costOfGoods.toString()).toBe("60");
    expect(products[0].revenue.eq(totals.netSales)).toBe(true);
    expect(products[0].grossProfit?.eq(totals.grossProfit)).toBe(true);
  });

  it("keeps a cancelled sale and its reversal in their respective periods", async () => {
    const f = await fixture();
    const s = await sale(f, "60", "2026-11-15T12:00:00Z");
    const r = await refund(f, s);
    await prisma.sale.update({ where: { id: s.id }, data: { status: "VOIDED" } });
    await prisma.saleReturn.update({ where: { id: r.id }, data: { type: "CANCELLATION" } });
    const november = await prisma.$transaction(tx =>
      getFinancialSalesTotals(tx, f.store.id, new Date("2026-11-01T00:00:00Z"), from));
    const december = await prisma.$transaction(tx =>
      getFinancialSalesTotals(tx, f.store.id, from, to));
    expect(november.netSales.toString()).toBe("100");
    expect(december.netSales.toString()).toBe("-100");
    expect(november.grossProfit.plus(december.grossProfit).toString()).toBe("0");
    const products = await getProductProfitability(f.store.id, from, to);
    expect(products[0].grossProfit?.eq(december.grossProfit)).toBe(true);
  });
});
