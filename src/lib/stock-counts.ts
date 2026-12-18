import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { MAX_STOCK, setStockCountInTransaction } from "@/lib/stock";
import { requireOperationalAccounting } from "@/lib/accounting/status";

type Actor = { storeId: string; userId: string };

async function authorize(tx: Prisma.TransactionClient, actor: Actor) {
  const user = await tx.user.findFirst({ where: { id: actor.userId, storeId: actor.storeId, active: true, role: { in: ["OWNER", "MANAGER"] } }, select: { id: true } });
  if (!user) throw new Error("COUNT_FORBIDDEN");
}

async function lockDraft(tx: Prisma.TransactionClient, actor: Actor, id: string, version: number) {
  await authorize(tx, actor);
  await tx.$queryRaw`SELECT "id" FROM "StockCount" WHERE "id" = ${id} AND "storeId" = ${actor.storeId} FOR UPDATE`;
  const count = await tx.stockCount.findFirst({ where: { id, storeId: actor.storeId } });
  if (!count) throw new Error("COUNT_NOT_FOUND");
  if (count.status !== "DRAFT") throw new Error("COUNT_NOT_DRAFT");
  if (count.version !== version) throw new Error("COUNT_VERSION_CHANGED");
  return count;
}

function amount(raw: string, places: number) {
  const normalized = raw.trim().replace(",", ".");
  if (!new RegExp(`^\\d{1,9}(\\.\\d{1,${places}})?$`).test(normalized)) throw new Error("COUNT_INVALID_QUANTITY");
  const result = new Prisma.Decimal(normalized);
  if (!result.isFinite() || result.isNegative() || result.gt(MAX_STOCK)) throw new Error("COUNT_INVALID_QUANTITY");
  return result;
}

export async function createStockCount(db: PrismaClient, actor: Actor, input: { title: string; categoryId?: string }) {
  const title = input.title.trim();
  if (!title || title.length > 120) throw new Error("COUNT_TITLE_REQUIRED");
  return db.$transaction(async tx => {
    await authorize(tx, actor);
    if (input.categoryId && !await tx.category.findFirst({ where: { id: input.categoryId, storeId: actor.storeId }, select: { id: true } })) throw new Error("COUNT_INVALID_CATEGORY");
    const products = await tx.product.findMany({ where: { storeId: actor.storeId, active: true, ...(input.categoryId ? { categoryId: input.categoryId } : {}) },
      select: { id: true, name: true, unit: true, inventory: { select: { quantity: true } } }, take: 2001, orderBy: { id: "asc" } });
    if (!products.length) throw new Error("COUNT_NO_PRODUCTS");
    if (products.length > 2000) throw new Error("COUNT_SELECT_CATEGORY");
    return tx.stockCount.create({ data: { storeId: actor.storeId, createdById: actor.userId, title,
      lines: { create: products.map(product => ({ productId: product.id, productNameSnapshot: product.name, unitSnapshot: product.unit, expectedQuantity: product.inventory?.quantity ?? 0 })) } }, select: { id: true } });
  });
}

export async function saveStockCountLine(db: PrismaClient, actor: Actor, input: {
  id: string; lineId: string; version: number; countedQuantity: string; confirmedUnitCost: string;
}) {
  return db.$transaction(async tx => {
    await lockDraft(tx, actor, input.id, input.version);
    const line = await tx.stockCountLine.findFirst({ where: { id: input.lineId, stockCountId: input.id, product: { storeId: actor.storeId } }, include: { product: { select: { unit: true } } } });
    if (!line) throw new Error("COUNT_LINE_NOT_FOUND");
    if (!line.unitSnapshot || line.unitSnapshot !== line.product.unit) throw new Error("COUNT_PRODUCT_CHANGED");
    const counted = amount(input.countedQuantity, 3);
    if (line.product.unit === "PIECE" && !counted.isInteger()) throw new Error("COUNT_INVALID_PIECE_QUANTITY");
    const cost = input.confirmedUnitCost.trim() ? amount(input.confirmedUnitCost, 6) : null;
    await tx.stockCountLine.update({ where: { id: line.id }, data: { countedQuantity: counted, confirmedUnitCost: cost } });
    await tx.stockCount.update({ where: { id: input.id }, data: { version: { increment: 1 } } });
  });
}

export async function refreshStockCountLine(db: PrismaClient, actor: Actor, input: { id: string; lineId: string; version: number }) {
  return db.$transaction(async tx => {
    await lockDraft(tx, actor, input.id, input.version);
    const line = await tx.stockCountLine.findFirst({ where: { id: input.lineId, stockCountId: input.id, product: { storeId: actor.storeId } }, include: { product: { include: { inventory: true } } } });
    if (!line) throw new Error("COUNT_LINE_NOT_FOUND");
    // Never silently rebase a physical count over intervening sales. Explicit recount required.
    await tx.stockCountLine.update({ where: { id: line.id }, data: { expectedQuantity: line.product.inventory?.quantity ?? 0, productNameSnapshot: line.product.name, unitSnapshot: line.product.unit, countedQuantity: null, confirmedUnitCost: null } });
    await tx.stockCount.update({ where: { id: input.id }, data: { version: { increment: 1 } } });
  });
}

export async function approveStockCount(db: PrismaClient, actor: Actor, input: { id: string; version: number }) {
  return db.$transaction(async tx => {
    await authorize(tx, actor);
    await tx.$queryRaw`SELECT "id" FROM "StockCount" WHERE "id" = ${input.id} AND "storeId" = ${actor.storeId} FOR UPDATE`;
    const existing = await tx.stockCount.findFirst({ where: { id: input.id, storeId: actor.storeId } });
    if (existing?.status === "APPROVED") return existing.id; // Durable approval idempotency.
    const count = await lockDraft(tx, actor, input.id, input.version);
    await requireOperationalAccounting(tx, actor.storeId);
    const lines = await tx.stockCountLine.findMany({ where: { stockCountId: count.id }, include: { product: { select: { unit: true, storeId: true } } }, orderBy: { productId: "asc" } });
    if (!lines.length || lines.some(line => line.countedQuantity === null)) throw new Error("COUNT_INCOMPLETE");
    for (const line of lines) {
      if (line.product.storeId !== actor.storeId || !line.unitSnapshot || line.unitSnapshot !== line.product.unit) throw new Error("COUNT_PRODUCT_CHANGED");
      const result = await setStockCountInTransaction(tx, { storeId: actor.storeId, userId: actor.userId, productId: line.productId,
        expectedQuantity: line.expectedQuantity.toString(), quantity: line.countedQuantity!.toString(),
        confirmedUnitCost: line.confirmedUnitCost?.toString(), note: `Sayım: ${count.title} (${count.id})` });
      await tx.stockCountLine.update({ where: { id: line.id }, data: { movementId: result.movementId } });
    }
    await tx.stockCount.update({ where: { id: count.id }, data: { status: "APPROVED", approvedById: actor.userId, approvedAt: new Date(), version: { increment: 1 } } });
    return count.id;
  }, { timeout: 60_000 });
}

export async function cancelStockCount(db: PrismaClient, actor: Actor, input: { id: string; version: number }) {
  return db.$transaction(async tx => {
    await lockDraft(tx, actor, input.id, input.version);
    await tx.stockCount.update({ where: { id: input.id }, data: { status: "CANCELLED", version: { increment: 1 } } });
  });
}
