import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import "./safety";

vi.mock("server-only", () => ({}));
import { prisma } from "@/lib/prisma";
import { getStockIntegrityAudit, loadStockIntegrityAudit, STOCK_AUDIT_PREVIEW_LIMIT } from "@/lib/stock-integrity-audit";

async function fixture() {
  const store = await prisma.store.create({ data: { name: "Stock audit " + randomUUID() } });
  async function product(name: string, quantity?: string, active = true) {
    const p = await prisma.product.create({ data: { name, storeId: store.id, active, salePrice: "1" } });
    if (quantity !== undefined) await prisma.inventory.create({ data: { storeId: store.id, productId: p.id, quantity } });
    return p;
  }
  async function move(productId: string, change: string, before: string | null, after: string | null, day = 1, type: "INITIAL"|"SALE"|"ADJUSTMENT" = "ADJUSTMENT") {
    return prisma.stockMovement.create({ data: {
      storeId: store.id, productId, type, quantityChange: change, stockBefore: before, stockAfter: after,
      createdAt: new Date(Date.UTC(2026, 11, day)),
    } });
  }
  return { store, product, move };
}

describe("stock integrity audit against real PostgreSQL", () => {
  afterAll(() => prisma.$disconnect());

  it("separates offsetting quantity differences from valid, unanchored and incomplete histories; isolates tenant", async () => {
    const own = await fixture(), foreign = await fixture();
    const over = await own.product("Overstated own", "3.750");
    const under = await own.product("Understated archived", "1.250", false);
    const good = await own.product("Correct own", "2.500");
    const missing = await own.product("No scoped inventory");
    await own.product("No history", "5");
    const malformed = await own.product("Invalid movement", "8");
    const incomplete = await own.product("Incomplete snapshots", "2");
    const unanchored = await own.product("Unknown opening", "7");
    const tied = await own.product("Ambiguous first timestamp", "4");
    for (const p of [over, under, good]) {
      await own.move(p.id, "5.500", "0", "5.500", 1, "INITIAL");
      await own.move(p.id, "-3", "5.500", "2.500", 2, "SALE");
    }
    await own.move(malformed.id, "5", "0", "8");
    await own.move(incomplete.id, "2", null, "2");
    await own.move(unanchored.id, "2", "5", "7");
    await own.move(tied.id, "2", "0", "2");
    await own.move(tied.id, "2", "2", "4");
    await own.move(missing.id, "1", "0", "1");

    const foreignProduct = await foreign.product("Foreign private product", "100");
    await foreign.move(foreignProduct.id, "5", "0", "3");
    const foreignNoInventory = await foreign.product("Foreign private no inventory");
    await own.move(foreignProduct.id, "1", "0", "2");
    await prisma.inventory.create({ data: { storeId: own.store.id, productId: foreignNoInventory.id, quantity: "200" } });

    const inventoryBefore = await prisma.inventory.findMany({ where: { storeId: own.store.id }, orderBy: { id: "asc" } });
    const movementsBefore = await prisma.stockMovement.findMany({ where: { storeId: own.store.id }, orderBy: { id: "asc" } });
    const audit = await loadStockIntegrityAudit(own.store.id);
    expect(audit.coverage).toEqual({ products: 9, checked: 3, missingInventory: 1, noHistory: 1, incompleteHistory: 2, unanchored: 2 });
    expect(audit.balances.total).toBe(2);
    expect(audit.balances.rows.map(r => ({ id: r.id, difference: r.difference, active: r.active })).sort((a,b) => a.id.localeCompare(b.id))).toEqual([
      { id: over.id, difference: "1.250", active: true },
      { id: under.id, difference: "-1.250", active: false },
    ].sort((a,b) => a.id.localeCompare(b.id)));
    expect(audit.movements.total).toBe(1);
    expect(audit.movements.rows[0].productId).toBe(malformed.id);
    expect(audit.scope).toEqual({ movements: 1, inventories: 1 });
    expect(JSON.stringify(audit, (_,v) => typeof v === "bigint" ? v.toString() : v)).not.toContain("Foreign private");
    expect(await prisma.inventory.findMany({ where: { storeId: own.store.id }, orderBy: { id: "asc" } })).toEqual(inventoryBefore);
    expect(await prisma.stockMovement.findMany({ where: { storeId: own.store.id }, orderBy: { id: "asc" } })).toEqual(movementsBefore);
  });

  it("uses the exact total and bounded previews; rejects attempted writes inside a read-only snapshot", async () => {
    const own = await fixture();
    for (let i = 0; i < STOCK_AUDIT_PREVIEW_LIMIT + 2; i++) {
      const a = await own.product("Mismatch " + i, "3");
      await own.move(a.id, "2", "0", "2");
      const b = await own.product("Wrong row " + i, "3");
      await own.move(b.id, "2", "0", "3");
    }
    const audit = await loadStockIntegrityAudit(own.store.id);
    expect(audit.balances.total).toBe(27);
    expect(audit.balances.rows).toHaveLength(25);
    expect(audit.movements.total).toBe(27);
    expect(audit.movements.rows).toHaveLength(25);
    await expect(prisma.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await getStockIntegrityAudit(tx, own.store.id);
      await tx.store.update({ where: { id: own.store.id }, data: { name: "must not write" } });
    }, { isolationLevel: "RepeatableRead" })).rejects.toThrow();
  });

  it("does not represent an empty store as having covered inventory", async () => {
    const own = await fixture();
    const audit = await loadStockIntegrityAudit(own.store.id);
    expect(audit.coverage).toEqual({ products: 0, checked: 0, missingInventory: 0, noHistory: 0, incompleteHistory: 0, unanchored: 0 });
    expect(audit.balances).toEqual({ total: 0, rows: [] });
    expect(audit.movements).toEqual({ total: 0, rows: [] });
  });
});
