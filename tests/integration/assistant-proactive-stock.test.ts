import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { prisma } from "@/lib/prisma";
import { getProactiveStockRisks, PROACTIVE_STOCK_LIMIT } from "@/lib/smart-assistant/proactive-stock";
import { DAY_MS } from "@/lib/smart-assistant/time";

const now = new Date("2026-12-18T00:00:00Z");
const opening = new Date("2026-08-01T00:00:00Z");
const lastCompletedDay = new Date("2026-12-17T12:00:00Z");

async function fixture() {
  const store = await prisma.store.create({ data: { name: `Proactive test ${randomUUID()}`, createdAt: opening } });
  const user = await prisma.user.create({
    data: { storeId: store.id, name: "Synthetic owner", email: `${randomUUID()}@proactive.invalid`, passwordHash: "test-only", role: "OWNER" },
  });
  const supplier = await prisma.supplier.create({ data: { storeId: store.id, name: "Synthetic supplier" } });
  return { store, user, supplier };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function product(data: Fixture, name: string, options: { quantity?: string; minimum?: string; active?: boolean; inventoryStore?: string } = {}) {
  return prisma.product.create({
    data: {
      storeId: data.store.id, name, salePrice: "20", unit: "PIECE", createdAt: opening,
      minStock: options.minimum ?? "1", active: options.active ?? true,
      inventory: { create: { storeId: options.inventoryStore ?? data.store.id, quantity: options.quantity ?? "5" } },
    },
  });
}

async function sale(data: Fixture, productIds: readonly string[], date = lastCompletedDay, status: "COMPLETED" | "VOIDED" = "COMPLETED", unit: "PIECE" | "KG" = "PIECE") {
  return prisma.sale.create({
    data: {
      storeId: data.store.id, userId: data.user.id, paymentMethod: "CASH",
      total: "40", createdAt: date, status,
      items: { create: productIds.map(id => ({ productId: id, productName: "Fixture", unit, quantity: "2", unitPrice: "20", lineTotal: "40" })) },
    },
  });
}

async function steadyHistory(data: Fixture, ids: string[]) {
  const oldest = new Date(+lastCompletedDay - 89 * DAY_MS);
  const sales = Array.from({ length: 90 }, (_, index) => ({
    id: randomUUID(), storeId: data.store.id, userId: data.user.id,
    paymentMethod: "CASH" as const, total: "40",
    createdAt: new Date(+oldest + index * DAY_MS),
  }));
  await prisma.sale.createMany({ data: sales });
  await prisma.saleItem.createMany({
    data: sales.flatMap(entry => ids.map(id => ({
      saleId: entry.id, productId: id, productName: "Verified fixture",
      unit: "PIECE" as const, quantity: "2", unitPrice: "20", lineTotal: "40",
    }))),
  });
  await prisma.stockMovement.createMany({
    data: ids.flatMap(id => [
      {
        storeId: data.store.id, productId: id, userId: data.user.id,
        type: "INITIAL" as const, createdAt: opening, stockBefore: "0", stockAfter: "185", quantityChange: "185",
      },
      ...sales.map((entry, index) => ({
        storeId: data.store.id, productId: id, userId: data.user.id,
        type: "SALE" as const, createdAt: entry.createdAt, saleId: entry.id,
        stockBefore: String(185 - index * 2), stockAfter: String(183 - index * 2), quantityChange: "-2",
      })),
    ]),
  });
}

async function order(data: Fixture, productId: string, date: string | null, quantity = "10", received = "0", supplierId = data.supplier.id) {
  return prisma.procurementOrder.create({
    data: {
      storeId: data.store.id, supplierId, reference: randomUUID(), status: "APPROVED",
      createdAt: new Date("2026-12-01"), approvedAt: new Date("2026-12-02"),
      expectedAt: date ? new Date(date + "T00:00:00Z") : null,
      lines: { create: { productId, unit: "PIECE", quantity, received } },
    },
  });
}

afterAll(async () => { await prisma.$disconnect(); });

describe("real PostgreSQL proactive stock risk", () => {
  it("models only verified demand above static threshold with earlier and later inbound supply, uncertainty and tenant isolation", async () => {
    const own = await fixture(), foreign = await fixture();
    const risk = await product(own, "Risk above minimum");
    const early = await product(own, "Early partial receipt");
    const later = await product(own, "Delayed delivery");
    const undated = await product(own, "Unknown delivery");
    const overdue = await product(own, "Overdue delivery");
    const brokenScope = await product(own, "Invalid supplier scope");
    const noHistory = await product(own, "No movements");
    const invalid = await product(own, "Invalid stock ledger");
    const staticLow = await product(own, "At static threshold", { quantity: "1" });
    const inactive = await product(own, "Inactive", { active: false });
    const crossed = await product(own, "Foreign inventory", { inventoryStore: foreign.store.id });
    const foreignItem = await product(foreign, "Foreign product");
    const voided = await product(own, "Voided only");
    const today = await product(own, "Today only");
    const wrongUnit = await product(own, "Wrong unit");
    await steadyHistory(own, [risk.id, early.id, later.id, undated.id, overdue.id, brokenScope.id]);
    await order(own, early.id, "2026-12-19", "15", "5"); // 10 remaining, arrives before depletion
    await order(own, later.id, "2026-12-23"); // 4.875 days from now
    await order(own, undated.id, null);
    await order(own, overdue.id, "2026-12-17");
    await order(own, brokenScope.id, "2026-12-19", "10", "0", foreign.supplier.id);
    await sale(own, [noHistory.id, invalid.id, staticLow.id, inactive.id, crossed.id, foreignItem.id]);
    await sale(foreign, [foreignItem.id]); // no foreign details
    await sale(own, [voided.id], lastCompletedDay, "VOIDED");
    await sale(own, [today.id], now);
    await sale(own, [wrongUnit.id], lastCompletedDay, "COMPLETED", "KG");
    await prisma.stockMovement.create({ data: {
      storeId: own.store.id, productId: invalid.id, type: "INITIAL",
      createdAt: opening, stockBefore: "0", stockAfter: "4", quantityChange: "4",
    } });

    const before = await prisma.procurementOrder.count({ where: { storeId: own.store.id } });
    const result = await getProactiveStockRisks(own.store.id, 7, now);

    expect(result).toMatchObject({
      status: "READY", eligible: 8, evaluated: 8, checked: 3,
      excluded: { invalidHistory: 1, insufficientHistory: 1, noPositiveDemand: 0, lowConfidence: 0, uncertainReceipts: 3 },
    });
    expect(result.rows.map(row => row.id).sort()).toEqual([risk.id, later.id].sort());
    expect(result.rows.find(row => row.id === risk.id)).toMatchObject({
      quantity: "5.000", minimum: "1.000", firstShortageDays: "2.500",
      endingShortfall: "9.000", pendingInHorizon: "0", action: "REVIEW_PURCHASE",
    });
    expect(result.rows.find(row => row.id === later.id)).toMatchObject({
      firstShortageDays: "2.500", peakShortfall: "4.750",
      endingShortfall: "0.000", pendingInHorizon: "10", action: "EXPEDITE",
    });
    expect(result.rows.every(row => row.quality === "HIGH" || row.quality === "MEDIUM")).toBe(true);
    expect(await prisma.procurementOrder.count({ where: { storeId: own.store.id } })).toBe(before);
    expect(await prisma.journalEntry.count({ where: { storeId: own.store.id } })).toBe(0);
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: risk.id } })).quantity.toString()).toBe("5");
  });

  it("bounds the modeled screen, exposes excluded coverage, and declines unconfigured or too-long leads", async () => {
    const own = await fixture();
    const ids = [];
    for (let index = 0; index < PROACTIVE_STOCK_LIMIT + 3; index++) {
      ids.push((await product(own, `Screen ${index}`)).id);
    }
    await sale(own, ids);
    const result = await getProactiveStockRisks(own.store.id, 7, now);
    expect(result).toMatchObject({
      status: "READY", eligible: 43, evaluated: 40, checked: 0,
      excluded: { insufficientHistory: 40 }, rows: [],
    });
    expect(await getProactiveStockRisks(own.store.id, undefined, now)).toMatchObject({ status: "LEAD_REQUIRED", evaluated: 0 });
    expect(await getProactiveStockRisks(own.store.id, 31, now)).toMatchObject({ status: "LEAD_OUT_OF_RANGE", evaluated: 0 });
  });
});
