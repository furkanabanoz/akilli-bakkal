import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { prisma } from "@/lib/prisma";
import { getInventoryInsights } from "@/lib/inventory-insights-query";

const now = new Date("2026-12-18T00:30:00Z");
const opening = new Date("2026-09-01T00:00:00Z");
async function fixture() {
  const store = await prisma.store.create({ data: { name: `Insight ${randomUUID()}`, createdAt: opening } });
  const user = await prisma.user.create({ data: { storeId: store.id, name: "Synthetic owner", email: `${randomUUID()}@insight.invalid`, passwordHash: "test-only", role: "OWNER" } });
  const product = await prisma.product.create({ data: { storeId: store.id, name: "Stock insight item", salePrice: "10", unit: "KG", createdAt: opening, inventory: { create: { storeId: store.id, quantity: "5" } } } });
  return { store, user, product };
}
async function sale(data: Awaited<ReturnType<typeof fixture>>, date: string, quantity: string, status: "COMPLETED" | "VOIDED" = "COMPLETED") {
  return prisma.sale.create({ data: { storeId: data.store.id, userId: data.user.id, paymentMethod: "CASH", total: "10", createdAt: new Date(date), status,
    items: { create: { productId: data.product.id, productName: data.product.name, unit: "KG", quantity, unitPrice: "10", lineTotal: "10" } } }, include: { items: true } });
}
afterAll(async () => { await prisma.$disconnect(); });

describe("PostgreSQL inventory insights", () => {
  it("uses Istanbul midnight, excludes void/future sales, nets returns and keeps stores isolated without writes", async () => {
    const data = await fixture(), other = await fixture();
    await sale(data, "2026-09-01T00:00:00Z", "1");
    await sale(data, "2026-10-01T12:00:00Z", "6");
    await sale(data, "2026-11-01T12:00:00Z", "5");
    await sale(data, "2026-12-01T12:00:00Z", "4");
    await sale(data, "2026-12-11T20:59:59Z", "2");
    const current = await sale(data, "2026-12-11T21:00:00Z", "3");
    await sale(data, "2026-12-15T12:00:00Z", "99", "VOIDED");
    await sale(data, "2027-01-01T12:00:00Z", "999");
    await sale(other, "2026-12-12T12:00:00Z", "888");
    await prisma.saleReturn.create({ data: { storeId: data.store.id, userId: data.user.id, saleId: current.id, type: "RETURN", method: "CASH", total: "10", createdAt: new Date("2026-12-15T12:00:00Z"),
      items: { create: { saleItemId: current.items[0].id, productName: data.product.name, quantity: "1", lineTotal: "10" } } } });
    const result = await getInventoryInsights(prisma, data.store.id, { page: 1 }, now);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].sales).toMatchObject({ sold7: "2.000", sold30: "8.000", sold60: "13.000", sold90: "19.000", invalid: false });
    expect(result.rows[0].insight).toMatchObject({ daily30: "0.266667", coverDays: "18.8", inventoryValue: null, recommendedQuantity: null });
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } })).quantity.toString()).toBe("5");
    expect(await prisma.stockMovement.count({ where: { storeId: data.store.id } })).toBe(0);
    expect(await prisma.journalEntry.count({ where: { storeId: data.store.id } })).toBe(0);
  });

  it("paginates 50 rows, reports dormant stock only with history and flags corrupt returns", async () => {
    const data = await fixture();
    await sale(data, "2026-09-01T00:00:00Z", "1");
    for (let index = 0; index < 51; index++) await prisma.product.create({ data: { storeId: data.store.id, name: `Bulk ${String(index).padStart(2, "0")}`, salePrice: "1", createdAt: opening, inventory: { create: { storeId: data.store.id, quantity: "1", averageCost: "0.5", inventoryValue: "0.5" } } } });
    const first = await getInventoryInsights(prisma, data.store.id, { page: 1, q: "Bulk" }, now);
    const second = await getInventoryInsights(prisma, data.store.id, { page: 2, q: "Bulk" }, now);
    expect(first.rows).toHaveLength(50); expect(first.hasNext).toBe(true);
    expect(second.rows).toHaveLength(1); expect(second.hasNext).toBe(false);
    expect(first.rows[0].insight).toMatchObject({ dormantDays: 90, inventoryValue: "0.5", coverDays: null });
    const recent = await sale(data, "2026-12-15T12:00:00Z", "1");
    await prisma.saleReturn.create({ data: { storeId: data.store.id, userId: data.user.id, saleId: recent.id, type: "RETURN", method: "CASH", total: "10", createdAt: new Date("2026-12-16T12:00:00Z"),
      items: { create: { saleItemId: recent.items[0].id, productName: data.product.name, quantity: "2", lineTotal: "10" } } } });
    const inconsistent = await getInventoryInsights(prisma, data.store.id, { page: 1, q: data.product.name }, now);
    expect(inconsistent.rows[0].sales.invalid).toBe(true); expect(inconsistent.rows[0].insight).toBeNull();
  });
});
