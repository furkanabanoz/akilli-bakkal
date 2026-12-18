
import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { calculateOpeningStock } from "./stock-valuation";
import { getAccountingStatus } from "./status";

type OpeningStockInput = {
  storeId: string;
  userId: string;
  productId: string;
  expectedQuantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  note: string;
};

export async function initializeStockValuation(
  tx: Prisma.TransactionClient,
  input: OpeningStockInput,
) {
  const note = input.note.trim();

  if (note.length < 3 || note.length > 300) {
    throw new Error("OPENING_STOCK_NOTE_REQUIRED");
  }

  const store = await getAccountingStatus(tx, input.storeId);

  if (store.accountingStatus !== "PREPARING") {
    throw new Error("ACCOUNTING_NOT_PREPARING");
  }

  const user = await tx.user.findFirst({
    where: {
      id: input.userId,
      storeId: input.storeId,
      active: true,
      role: "OWNER",
    },
    select: { id: true },
  });

  if (!user) {
    throw new Error("OPENING_STOCK_FORBIDDEN");
  }

  const inventory = await tx.inventory.findFirst({
    where: {
      storeId: input.storeId,
      productId: input.productId,
    },
    include: {
      product: {
        select: { name: true, storeId: true },
      },
    },
  });

  if (
    !inventory ||
    inventory.product.storeId !== input.storeId
  ) {
    throw new Error("INVENTORY_NOT_FOUND");
  }

  if (
    inventory.inventoryValue !== null ||
    inventory.averageCost !== null
  ) {
    throw new Error("STOCK_ALREADY_VALUED");
  }

  if (!inventory.quantity.eq(input.expectedQuantity)) {
    throw new Error("STOCK_CHANGED");
  }

  const valuation = calculateOpeningStock({
    quantity: inventory.quantity,
    unitCost: input.unitCost,
  });

  const updated = await tx.inventory.updateMany({
    where: {
      id: inventory.id,
      storeId: input.storeId,
      quantity: inventory.quantity,
      inventoryValue: null,
      averageCost: null,
    },
    data: {
      inventoryValue: valuation.inventoryValue,
      averageCost: valuation.averageCost,
    },
  });

  if (updated.count !== 1) {
    throw new Error("STOCK_CHANGED");
  }

  const movement = await tx.stockMovement.create({
    data: {
      storeId: input.storeId,
      productId: input.productId,
      userId: input.userId,
      type: "ADJUSTMENT",
      quantityChange: new Prisma.Decimal(0),
      stockBefore: inventory.quantity,
      stockAfter: inventory.quantity,
      unitCost: valuation.unitCost,
      valueChange: valuation.inventoryValue,
      valueAfter: valuation.inventoryValue,
      note: `Açılış değerlemesi: ${note}`,
    },
  });

  return {
    movementId: movement.id,
    ...valuation,
  };
}

export async function reverseOpeningStock(
  tx: Prisma.TransactionClient,
  input: {
    storeId: string;
    userId: string;
    productId: string;
    movementId: string;
    note: string;
  },
) {
  const note = input.note.trim();

  if (note.length < 10 || note.length > 300) {
    throw new Error("REVERSAL_NOTE_REQUIRED");
  }

  const store = await getAccountingStatus(tx, input.storeId);

  if (store.accountingStatus !== "PREPARING") {
    throw new Error("ACCOUNTING_NOT_PREPARING");
  }

  const owner = await tx.user.findFirst({
    where: {
      id: input.userId,
      storeId: input.storeId,
      active: true,
      role: "OWNER",
    },
  });

  if (!owner) {
    throw new Error("OPENING_STOCK_FORBIDDEN");
  }

  const inventory = await tx.inventory.findFirst({
    where: {
      storeId: input.storeId,
      productId: input.productId,
      product: { storeId: input.storeId },
    },
  });

  if (
    !inventory ||
    inventory.inventoryValue === null ||
    inventory.averageCost === null
  ) {
    throw new Error("STOCK_NOT_VALUED");
  }

  const latest = await tx.stockMovement.findFirst({
    where: {
      storeId: input.storeId,
      productId: input.productId,
    },
    orderBy: [
      { createdAt: "desc" },
      { id: "desc" },
    ],
  });

  if (
    !latest ||
    latest.id !== input.movementId ||
    latest.type !== "ADJUSTMENT" ||
    !latest.note?.startsWith("Açılış değerlemesi: ") ||
    !latest.quantityChange.isZero() ||
    latest.valueBefore !== null ||
    !latest.valueAfter?.eq(inventory.inventoryValue) ||
    !latest.stockBefore?.eq(inventory.quantity) ||
    !latest.stockAfter?.eq(inventory.quantity)
  ) {
    throw new Error("OPENING_STOCK_MOVEMENT_CHANGED");
  }

  const openingEntries = await tx.journalEntry.findMany({
    where: {
      storeId: input.storeId,
      sourceType: "OPENING_BALANCE",
      status: "POSTED",
      OR: [
        { idempotencyKey: "OPENING_RECONCILIATION:153" },
        {
          idempotencyKey: {
            startsWith: "OPENING_RECONCILIATION:153:",
          },
        },
      ],
    },
    select: { id: true },
  });

  for (const entry of openingEntries) {
    const reversal = await tx.journalEntry.findUnique({
      where: {
        storeId_idempotencyKey: {
          storeId: input.storeId,
          idempotencyKey: `OPENING_REVERSAL:${entry.id}`,
        },
      },
    });

    if (!reversal || reversal.status !== "POSTED") {
      throw new Error("REVERSE_STOCK_OPENING_JOURNAL_FIRST");
    }
  }

  const updated = await tx.inventory.updateMany({
    where: {
      id: inventory.id,
      storeId: input.storeId,
      quantity: inventory.quantity,
      inventoryValue: inventory.inventoryValue,
      averageCost: inventory.averageCost,
    },
    data: {
      inventoryValue: null,
      averageCost: null,
    },
  });

  if (updated.count !== 1) {
    throw new Error("STOCK_CHANGED");
  }

  const reversal = await tx.stockMovement.create({
    data: {
      storeId: input.storeId,
      productId: input.productId,
      userId: input.userId,
      type: "ADJUSTMENT",
      quantityChange: new Prisma.Decimal(0),
      stockBefore: inventory.quantity,
      stockAfter: inventory.quantity,
      unitCost: inventory.averageCost,
      valueBefore: inventory.inventoryValue,
      valueChange: inventory.inventoryValue.negated(),
      valueAfter: null,
      note: `Açılış değerlemesi iptali: ${note}`,
    },
  });

  await tx.auditEvent.create({
    data: {
      storeId: input.storeId,
      actorUserId: input.userId,
      action: "ACCOUNTING_OPENING_STOCK_REVERSED",
      details: JSON.stringify({
        productId: input.productId,
        originalMovementId: latest.id,
        reversalMovementId: reversal.id,
        quantity: inventory.quantity.toFixed(3),
        previousValue: inventory.inventoryValue.toFixed(2),
        previousAverageCost: inventory.averageCost.toFixed(6),
        note,
      }),
    },
  });

  return reversal;
}
