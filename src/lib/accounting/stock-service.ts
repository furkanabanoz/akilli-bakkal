
import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { lockStockValuation } from "./stock-lock";
import { postStockAdjustmentAccounting } from "./stock-adjustment";
import {
  calculateStockPurchase,
  calculateStockSale,
  calculateStockReturn,
  calculateStockCount,
} from "./stock-valuation";

type PurchaseStockInput = {
  storeId: string;
  userId: string;
  productId: string;
  purchaseId: string;
  quantity: Prisma.Decimal;
  netAmount: Prisma.Decimal;
  note?: string;
};

export async function recordValuedPurchaseStock(
  tx: Prisma.TransactionClient,
  input: PurchaseStockInput,
) {
  await lockStockValuation(tx, input.storeId);

  const product = await tx.product.findFirst({
    where: {
      id: input.productId,
      storeId: input.storeId,
      active: true,
    },
    select: { id: true },
  });

  if (!product) {
    throw new Error("INVALID_PRODUCTS");
  }

  const purchase = await tx.purchase.findFirst({
    where: {
      id: input.purchaseId,
      storeId: input.storeId,
    },
    select: { id: true },
  });

  if (!purchase) {
    throw new Error("INVALID_PURCHASE");
  }

  const inventory = await tx.inventory.upsert({
    where: { productId: input.productId },
    create: {
      productId: input.productId,
      storeId: input.storeId,
      quantity: 0,
    },
    update: {},
  });

  if (inventory.storeId !== input.storeId) {
    throw new Error("INVALID_PRODUCTS");
  }

  if (
    (inventory.averageCost === null) !==
    (inventory.inventoryValue === null)
  ) {
    throw new Error("STOCK_VALUE_MISMATCH");
  }

  const valuation = calculateStockPurchase({
    currentQuantity: inventory.quantity,
    currentValue: inventory.inventoryValue,
    purchaseQuantity: input.quantity,
    purchaseNetAmount: input.netAmount,
  });

  const updated = await tx.inventory.updateMany({
    where: {
      id: inventory.id,
      storeId: input.storeId,
      quantity: inventory.quantity,
      inventoryValue: inventory.inventoryValue,
      averageCost: inventory.averageCost,
    },
    data: {
      quantity: valuation.quantityAfter,
      inventoryValue: valuation.valueAfter,
      averageCost: valuation.averageCost,
    },
  });

  if (updated.count !== 1) {
    throw new Error("STOCK_CONCURRENT_UPDATE");
  }

  const movement = await tx.stockMovement.create({
    data: {
      storeId: input.storeId,
      userId: input.userId,
      productId: input.productId,
      purchaseId: input.purchaseId,
      type: "PURCHASE",
      quantityChange: input.quantity,
      stockBefore: valuation.quantityBefore,
      stockAfter: valuation.quantityAfter,
      unitCost: valuation.unitCost,
      valueBefore: valuation.valueBefore,
      valueChange: valuation.valueChange,
      valueAfter: valuation.valueAfter,
      note: input.note,
    },
  });

  return {
    movementId: movement.id,
    ...valuation,
  };
}


type SaleStockInput = {
  storeId: string;
  userId: string;
  productId: string;
  saleId: string;
  quantity: Prisma.Decimal;
  note?: string;
};

export async function recordValuedSaleStock(
  tx: Prisma.TransactionClient,
  input: SaleStockInput,
) {
  await lockStockValuation(tx, input.storeId);

  const sale = await tx.sale.findFirst({
    where: {
      id: input.saleId,
      storeId: input.storeId,
    },
    select: { id: true },
  });

  if (!sale) {
    throw new Error("INVALID_SALE");
  }

  const inventory = await tx.inventory.findFirst({
    where: {
      productId: input.productId,
      storeId: input.storeId,
      product: {
        storeId: input.storeId,
        active: true,
      },
    },
  });

  if (!inventory) {
    throw new Error("INVALID_PRODUCTS");
  }

  if (
    inventory.averageCost === null ||
    inventory.inventoryValue === null
  ) {
    throw new Error("STOCK_OPENING_VALUATION_REQUIRED");
  }

  const valuation = calculateStockSale({
    currentQuantity: inventory.quantity,
    currentValue: inventory.inventoryValue,
    saleQuantity: input.quantity,
  });

  const updated = await tx.inventory.updateMany({
    where: {
      id: inventory.id,
      storeId: input.storeId,
      quantity: inventory.quantity,
      inventoryValue: inventory.inventoryValue,
      averageCost: inventory.averageCost,
    },
    data: {
      quantity: valuation.quantityAfter,
      inventoryValue: valuation.valueAfter,
      averageCost: valuation.averageCost,
    },
  });

  if (updated.count !== 1) {
    throw new Error("STOCK_CONCURRENT_UPDATE");
  }

  const movement = await tx.stockMovement.create({
    data: {
      storeId: input.storeId,
      userId: input.userId,
      productId: input.productId,
      saleId: input.saleId,
      type: "SALE",
      quantityChange: input.quantity.negated(),
      stockBefore: valuation.quantityBefore,
      stockAfter: valuation.quantityAfter,
      unitCost: valuation.unitCost,
      valueBefore: valuation.valueBefore,
      valueChange: valuation.valueChange,
      valueAfter: valuation.valueAfter,
      note: input.note,
    },
  });

  return {
    movementId: movement.id,
    ...valuation,
  };
}


type ReturnStockInput = {
  storeId: string;
  userId: string;
  productId: string;
  saleId: string;
  saleReturnId: string;
  quantity: Prisma.Decimal;
  costAmount: Prisma.Decimal;
  note?: string;
};

export async function recordValuedReturnStock(
  tx: Prisma.TransactionClient,
  input: ReturnStockInput,
) {
  await lockStockValuation(tx, input.storeId);

  const saleReturn = await tx.saleReturn.findFirst({
    where: {
      id: input.saleReturnId,
      storeId: input.storeId,
      saleId: input.saleId,
    },
    select: { id: true },
  });

  if (!saleReturn) {
    throw new Error("INVALID_SALE_RETURN");
  }

  const inventory = await tx.inventory.findFirst({
    where: {
      productId: input.productId,
      storeId: input.storeId,
      product: {
        storeId: input.storeId,
      },
    },
  });

  if (!inventory) {
    throw new Error("INVALID_PRODUCTS");
  }

  if (
    inventory.averageCost === null ||
    inventory.inventoryValue === null
  ) {
    throw new Error("STOCK_OPENING_VALUATION_REQUIRED");
  }

  if (input.costAmount.decimalPlaces() > 2) {
    throw new Error("INVALID_RETURN_COST");
  }

  const valuation = calculateStockReturn({
    currentQuantity: inventory.quantity,
    currentValue: inventory.inventoryValue,
    returnQuantity: input.quantity,
    returnCostAmount: input.costAmount,
  });

  const updated = await tx.inventory.updateMany({
    where: {
      id: inventory.id,
      storeId: input.storeId,
      quantity: inventory.quantity,
      inventoryValue: inventory.inventoryValue,
      averageCost: inventory.averageCost,
    },
    data: {
      quantity: valuation.quantityAfter,
      inventoryValue: valuation.valueAfter,
      averageCost: valuation.averageCost,
    },
  });

  if (updated.count !== 1) {
    throw new Error("STOCK_CONCURRENT_UPDATE");
  }

  const movement = await tx.stockMovement.create({
    data: {
      storeId: input.storeId,
      userId: input.userId,
      productId: input.productId,
      saleId: input.saleId,
      saleReturnId: input.saleReturnId,
      type: "RETURN",
      quantityChange: input.quantity,
      stockBefore: valuation.quantityBefore,
      stockAfter: valuation.quantityAfter,
      unitCost: valuation.unitCost,
      valueBefore: valuation.valueBefore,
      valueChange: valuation.valueChange,
      valueAfter: valuation.valueAfter,
      note: input.note,
    },
  });

  return {
    movementId: movement.id,
    ...valuation,
  };
}

type ManualStockOutInput = {
  storeId: string;
  userId: string;
  productId: string;
  quantity: Prisma.Decimal;
  reason: "DAMAGED" | "EXPIRED" | "WASTE" | "COUNT_CORRECTION";
  note?: string | null;
};

export async function recordValuedManualStockOut(
  tx: Prisma.TransactionClient,
  input: ManualStockOutInput,
) {
  await lockStockValuation(tx, input.storeId);

  const inventory = await tx.inventory.findFirst({
    where: {
      productId: input.productId,
      storeId: input.storeId,
      product: { storeId: input.storeId },
    },
  });

  if (!inventory) {
    throw new Error("INVALID_PRODUCTS");
  }

  if (
    inventory.averageCost === null ||
    inventory.inventoryValue === null
  ) {
    throw new Error("STOCK_OPENING_VALUATION_REQUIRED");
  }

  const valuation = calculateStockSale({
    currentQuantity: inventory.quantity,
    currentValue: inventory.inventoryValue,
    saleQuantity: input.quantity,
  });

  const updated = await tx.inventory.updateMany({
    where: {
      id: inventory.id,
      storeId: input.storeId,
      quantity: inventory.quantity,
      inventoryValue: inventory.inventoryValue,
      averageCost: inventory.averageCost,
    },
    data: {
      quantity: valuation.quantityAfter,
      inventoryValue: valuation.valueAfter,
      averageCost: valuation.averageCost,
    },
  });

  if (updated.count !== 1) {
    throw new Error("STOCK_CONCURRENT_UPDATE");
  }

  const movement = await tx.stockMovement.create({
    data: {
      storeId: input.storeId,
      userId: input.userId,
      productId: input.productId,
      type: "MANUAL_OUT",
      reason: input.reason,
      quantityChange: input.quantity.negated(),
      stockBefore: valuation.quantityBefore,
      stockAfter: valuation.quantityAfter,
      unitCost: valuation.unitCost,
      valueBefore: valuation.valueBefore,
      valueChange: valuation.valueChange,
      valueAfter: valuation.valueAfter,
      note: input.note,
    },
  });

  await postStockAdjustmentAccounting(tx, {
    storeId: input.storeId,
    userId: input.userId,
    movementId: movement.id,
  });

  return {
    movementId: movement.id,
    ...valuation,
  };
}


type ValuedStockCountInput = {
  storeId: string;
  userId: string;
  productId: string;
  expectedQuantity: Prisma.Decimal;
  countedQuantity: Prisma.Decimal;
  confirmedUnitCost?: Prisma.Decimal;
  note?: string | null;
};

export async function recordValuedStockCount(
  tx: Prisma.TransactionClient,
  input: ValuedStockCountInput,
) {
  await lockStockValuation(tx, input.storeId);

  const inventory = await tx.inventory.findFirst({
    where: {
      productId: input.productId,
      storeId: input.storeId,
      product: { storeId: input.storeId },
    },
  });

  if (!inventory) {
    throw new Error("INVALID_PRODUCTS");
  }

  if (
    inventory.averageCost === null ||
    inventory.inventoryValue === null
  ) {
    throw new Error("STOCK_OPENING_VALUATION_REQUIRED");
  }

  if (!inventory.quantity.eq(input.expectedQuantity)) {
    throw new Error("STOCK_CHANGED");
  }

  const valuation = calculateStockCount({
    currentQuantity: inventory.quantity,
    currentValue: inventory.inventoryValue,
    countedQuantity: input.countedQuantity,
    confirmedUnitCost: input.confirmedUnitCost,
  });

  const updated = await tx.inventory.updateMany({
    where: {
      id: inventory.id,
      storeId: input.storeId,
      quantity: inventory.quantity,
      inventoryValue: inventory.inventoryValue,
      averageCost: inventory.averageCost,
    },
    data: {
      quantity: valuation.quantityAfter,
      inventoryValue: valuation.valueAfter,
      averageCost: valuation.averageCost,
    },
  });

  if (updated.count !== 1) {
    throw new Error("STOCK_CONCURRENT_UPDATE");
  }

  const movement = await tx.stockMovement.create({
    data: {
      storeId: input.storeId,
      userId: input.userId,
      productId: input.productId,
      type: "ADJUSTMENT",
      reason: "COUNT_CORRECTION",
      quantityChange: valuation.quantityAfter.minus(
        valuation.quantityBefore,
      ),
      stockBefore: valuation.quantityBefore,
      stockAfter: valuation.quantityAfter,
      unitCost: valuation.unitCost,
      valueBefore: valuation.valueBefore,
      valueChange: valuation.valueChange,
      valueAfter: valuation.valueAfter,
      note: input.note,
    },
  });

  await postStockAdjustmentAccounting(tx, {
    storeId: input.storeId,
    userId: input.userId,
    movementId: movement.id,
  });

  return {
    movementId: movement.id,
    ...valuation,
  };
}
