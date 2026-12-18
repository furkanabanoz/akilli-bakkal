import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { approveStockCount, cancelStockCount, createStockCount, refreshStockCountLine, saveStockCountLine } from "@/lib/stock-counts";
import { removeStock } from "@/lib/stock";
import { ensureDefaultAccountsInTransaction } from "@/lib/accounting/accounts";
import { createJournalEntry } from "@/lib/accounting/journal";
import { recordStockWaste } from "@/lib/stock-waste";

async function fixture() {
  const store = await prisma.store.create({ data: { name: `Count test ${randomUUID()}`, accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  const owner = await prisma.user.create({ data: { storeId: store.id, name: "Count owner", email: `${randomUUID()}@count.invalid`, passwordHash: "test-only", role: "OWNER" } });
  const cashier = await prisma.user.create({ data: { storeId: store.id, name: "Count cashier", email: `${randomUUID()}@count.invalid`, passwordHash: "test-only", role: "CASHIER" } });
  const products = [];
  for (const name of ["A", "B"]) products.push(await prisma.product.create({ data: { storeId: store.id, name, salePrice: "10", purchasePrice: "5", inventory: { create: { storeId: store.id, quantity: "10", averageCost: "5", inventoryValue: "50" } } } }));
  await prisma.$transaction(async tx => {
    await ensureDefaultAccountsInTransaction(tx, store.id);
    await createJournalEntry(tx, { storeId: store.id, userId: owner.id, description: "Synthetic opening", sourceType: "OPENING_BALANCE", idempotencyKey: randomUUID(), lines: [{ accountCode: "153", debit: "100" }, { accountCode: "500", credit: "100" }] });
  });
  const actor = { storeId: store.id, userId: owner.id };
  const count = await createStockCount(prisma, actor, { title: "Synthetic count" });
  const lines = await prisma.stockCountLine.findMany({ where: { stockCountId: count.id }, orderBy: { product: { name: "asc" } } });
  return { store, owner, cashier, products, actor, count, lines };
}

afterAll(async () => { await prisma.$disconnect(); });

describe("PostgreSQL stock-count documents", () => {
  it("keeps drafts non-financial and approves once under concurrent retries with balanced valuation", async () => {
    const data = await fixture();
    expect(await prisma.stockMovement.count({ where: { storeId: data.store.id } })).toBe(0);
    expect(await prisma.journalEntry.count({ where: { storeId: data.store.id } })).toBe(1);
    for (const [index, line] of data.lines.entries()) await saveStockCountLine(prisma, data.actor, { id: data.count.id, lineId: line.id, version: index, countedQuantity: index ? "10" : "9", confirmedUnitCost: "" });
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.products[0].id } })).quantity.toString()).toBe("10");
    const input = { id: data.count.id, version: 2 };
    expect(await Promise.all([approveStockCount(prisma, data.actor, input), approveStockCount(prisma, data.actor, input)])).toEqual([data.count.id, data.count.id]);
    const inventory = await prisma.inventory.findUniqueOrThrow({ where: { productId: data.products[0].id } });
    expect(inventory.quantity.toString()).toBe("9"); expect(inventory.inventoryValue?.toString()).toBe("45");
    expect(await prisma.stockMovement.count({ where: { storeId: data.store.id, reason: "COUNT_CORRECTION" } })).toBe(2);
    const entries = await prisma.journalEntry.findMany({ where: { storeId: data.store.id }, include: { lines: true } });
    expect(entries).toHaveLength(2);
    for (const entry of entries) expect(entry.lines.reduce((sum, line) => sum.plus(line.debit).minus(line.credit), new Prisma.Decimal(0)).isZero()).toBe(true);
    await expect(saveStockCountLine(prisma, data.actor, { ...input, lineId: data.lines[0].id, countedQuantity: "8", confirmedUnitCost: "" })).rejects.toThrow("COUNT_NOT_DRAFT");
  });

  it("rolls back the entire approval when a concurrent stock movement invalidates a later line, then requires recount", async () => {
    const data = await fixture();
    for (const [index, line] of data.lines.entries()) await saveStockCountLine(prisma, data.actor, { id: data.count.id, lineId: line.id, version: index, countedQuantity: index ? "9" : "8", confirmedUnitCost: "" });
    await removeStock(prisma, { ...data.actor, productId: data.products[1].id, quantity: "1", reason: "WASTE", note: "Synthetic movement" });
    await expect(approveStockCount(prisma, data.actor, { id: data.count.id, version: 2 })).rejects.toThrow("STOCK_CHANGED");
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.products[0].id } })).quantity.toString()).toBe("10");
    expect(await prisma.stockMovement.count({ where: { storeId: data.store.id, reason: "COUNT_CORRECTION" } })).toBe(0);
    expect((await prisma.stockCount.findUniqueOrThrow({ where: { id: data.count.id } })).status).toBe("DRAFT");
    await refreshStockCountLine(prisma, data.actor, { id: data.count.id, lineId: data.lines[1].id, version: 2 });
    await expect(approveStockCount(prisma, data.actor, { id: data.count.id, version: 3 })).rejects.toThrow("COUNT_INCOMPLETE");
    await saveStockCountLine(prisma, data.actor, { id: data.count.id, lineId: data.lines[1].id, version: 3, countedQuantity: "9", confirmedUnitCost: "" });
    await approveStockCount(prisma, data.actor, { id: data.count.id, version: 4 });
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.products[1].id } })).quantity.toString()).toBe("9");
  });

  it("enforces store/role isolation, quantity validation and optimistic draft editing", async () => {
    const data = await fixture(); const other = await fixture();
    await expect(createStockCount(prisma, { ...data.actor, userId: data.cashier.id }, { title: "Unauthorized" })).rejects.toThrow("COUNT_FORBIDDEN");
    await expect(approveStockCount(prisma, other.actor, { id: data.count.id, version: 0 })).rejects.toThrow("COUNT_NOT_FOUND");
    const input = { id: data.count.id, lineId: data.lines[0].id, version: 0, countedQuantity: "1", confirmedUnitCost: "" };
    await expect(saveStockCountLine(prisma, data.actor, { ...input, countedQuantity: "-1" })).rejects.toThrow("COUNT_INVALID_QUANTITY");
    await expect(saveStockCountLine(prisma, data.actor, { ...input, countedQuantity: "1.5" })).rejects.toThrow("COUNT_INVALID_PIECE_QUANTITY");
    const results = await Promise.allSettled([saveStockCountLine(prisma, data.actor, input), saveStockCountLine(prisma, data.actor, { ...input, countedQuantity: "2" })]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    await cancelStockCount(prisma, data.actor, { id: data.count.id, version: 1 });
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.products[0].id } })).quantity.toString()).toBe("10");
  });

  it("serializes count approval against a truly concurrent stock-out without losing either outcome", async () => {
    const data = await fixture();
    for (const [index, line] of data.lines.entries()) await saveStockCountLine(prisma, data.actor, { id: data.count.id, lineId: line.id, version: index, countedQuantity: index ? "10" : "9", confirmedUnitCost: "" });
    const [approval, stockOut] = await Promise.allSettled([
      approveStockCount(prisma, data.actor, { id: data.count.id, version: 2 }),
      removeStock(prisma, { ...data.actor, productId: data.products[0].id, quantity: "1", reason: "WASTE", note: "Concurrent synthetic movement" }),
    ]);
    expect(stockOut.status).toBe("fulfilled");
    const inventory = await prisma.inventory.findUniqueOrThrow({ where: { productId: data.products[0].id } });
    expect(inventory.quantity.toString()).toBe(approval.status === "fulfilled" ? "8" : "9");
    if (approval.status === "rejected") expect(String(approval.reason)).toContain("STOCK_CHANGED");
    expect(await prisma.stockMovement.count({ where: { storeId: data.store.id, reason: "WASTE" } })).toBe(1);
    const entries = await prisma.journalEntry.findMany({ where: { storeId: data.store.id }, include: { lines: true } });
    for (const entry of entries) expect(entry.lines.reduce((sum, line) => sum.plus(line.debit).minus(line.credit), new Prisma.Decimal(0)).isZero()).toBe(true);
  });

  it("preserves product name/unit snapshots and refuses a changed or unknown unit until explicit recount", async () => {
    const data = await fixture();
    for (const [index, line] of data.lines.entries()) await saveStockCountLine(prisma, data.actor, { id: data.count.id, lineId: line.id, version: index, countedQuantity: "9", confirmedUnitCost: "" });
    await prisma.product.update({ where: { id: data.products[0].id }, data: { name: "Renamed product", unit: "KG" } });
    expect((await prisma.stockCountLine.findUniqueOrThrow({ where: { id: data.lines[0].id } })).productNameSnapshot).toBe("A");
    await expect(approveStockCount(prisma, data.actor, { id: data.count.id, version: 2 })).rejects.toThrow("COUNT_PRODUCT_CHANGED");
    await refreshStockCountLine(prisma, data.actor, { id: data.count.id, lineId: data.lines[0].id, version: 2 });
    const line = await prisma.stockCountLine.findUniqueOrThrow({ where: { id: data.lines[0].id } });
    expect(line.countedQuantity).toBeNull(); expect(line.unitSnapshot).toBe("KG");
    await saveStockCountLine(prisma, data.actor, { id: data.count.id, lineId: data.lines[0].id, version: 3, countedQuantity: "8.5", confirmedUnitCost: "" });
    await approveStockCount(prisma, data.actor, { id: data.count.id, version: 4 });
    expect((await prisma.stockCountLine.findUniqueOrThrow({ where: { id: line.id } })).productNameSnapshot).toBe("Renamed product");
  });

  it("records a repeated waste request once and refuses payload changes with balanced stock expense", async () => {
    const data = await fixture();
    const input = { ...data.actor, productId: data.products[0].id, operationId: randomUUID(), quantity: "1", reason: "WASTE:THEFT", note: "Synthetic loss review" };
    const [first, repeated] = await Promise.all([recordStockWaste(prisma, input), recordStockWaste(prisma, input)]);
    expect(first.movementId).toBe(repeated.movementId);
    await expect(recordStockWaste(prisma, { ...input, quantity: "2" })).rejects.toThrow("OPERATION_CHANGED");
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: input.productId } })).quantity.toString()).toBe("9");
    const movement = await prisma.stockMovement.findUniqueOrThrow({ where: { id: first.movementId } });
    expect(movement.note).toContain("[ZAYI:THEFT]"); expect(movement.unitCost?.toString()).toBe("5");
    expect(movement.valueChange?.toString()).toBe("-5");
    expect(await prisma.auditEvent.count({ where: { storeId: data.store.id, action: "STOCK_WASTE" } })).toBe(1);
    expect(await prisma.stockMovement.count({ where: { storeId: data.store.id, type: "MANUAL_OUT" } })).toBe(1);
    const entries = await prisma.journalEntry.findMany({ where: { storeId: data.store.id }, include: { lines: true } });
    expect(entries).toHaveLength(2);
    for (const entry of entries) expect(entry.lines.reduce((sum, line) => sum.plus(line.debit).minus(line.credit), new Prisma.Decimal(0)).isZero()).toBe(true);
  });

  it("rolls waste back on journal failure and preserves role, stock and request-key validation", async () => {
    const data = await fixture();
    const input = { ...data.actor, productId: data.products[0].id, operationId: randomUUID(), quantity: "1", reason: "WASTE:SPOILAGE", note: "Synthetic spoiled goods" };
    await expect(recordStockWaste(prisma, { ...input, userId: data.cashier.id })).rejects.toThrow("WASTE_FORBIDDEN");
    await expect(recordStockWaste(prisma, { ...input, operationId: "" })).rejects.toThrow("INVALID_OPERATION");
    await expect(recordStockWaste(prisma, { ...input, quantity: "11" })).rejects.toThrow("INSUFFICIENT_STOCK");
    await prisma.chartOfAccount.updateMany({ where: { storeId: data.store.id, code: "689" }, data: { isActive: false } });
    await expect(recordStockWaste(prisma, input)).rejects.toThrow();
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: input.productId } })).quantity.toString()).toBe("10");
    expect(await prisma.stockMovement.count({ where: { storeId: data.store.id, type: "MANUAL_OUT" } })).toBe(0);
    expect(await prisma.auditEvent.count({ where: { storeId: data.store.id, action: "STOCK_WASTE" } })).toBe(0);
  });
});
