
import { requireOperationalAccounting } from "@/lib/accounting/status";
import {
  recordValuedManualStockOut,
  recordValuedStockCount,
} from "@/lib/accounting/stock-service";
import { Prisma } from "@/generated/prisma/client";
import type {
  PrismaClient,
  StockMovementReason,
} from "@/generated/prisma/client";

/** Decimal(12,3) alanının alabileceği en büyük değer. */
export const MAX_STOCK = new Prisma.Decimal("999999999.999");

export type StockErrorCode =
  | "INVALID_OPERATION"
  | "OPERATION_CHANGED"
  | "INVALID_QUANTITY"
  | "INVALID_COUNT"
  | "INVALID_UNIT_QUANTITY"
  | "PRODUCT_NOT_FOUND"
  | "INSUFFICIENT_STOCK"
  | "STOCK_LIMIT_EXCEEDED"
  | "STOCK_CHANGED"
  | "STOCK_VALUATION_REQUIRED"
  | "STOCK_COUNT_COST_REQUIRED"
  | "REASON_REQUIRED"
  | "NOTE_REQUIRED"
  | "NOTE_TOO_LONG";

export class StockError extends Error {
  code: StockErrorCode;

  constructor(code: StockErrorCode) {
    super(code);
    this.name = "StockError";
    this.code = code;
  }
}

export const stockErrorMessages: Record<StockErrorCode, string> = {
  INVALID_OPERATION: "İşlem anahtarı geçersiz. Formu yenileyerek yeniden deneyin.",
  OPERATION_CHANGED: "Bu işlem anahtarı daha önce farklı bilgilerle kullanıldı. Önce stok hareketi geçmişini kontrol edin.",
  INVALID_QUANTITY:
    "Miktar geçersiz. Sıfırdan büyük, en fazla 3 ondalıklı bir sayı gir.",
  INVALID_COUNT:
    "Sayım miktarı sıfır veya daha büyük, en fazla 3 ondalıklı olmalıdır.",
  INVALID_UNIT_QUANTITY:
    "Adet olarak takip edilen ürünlerde küsuratlı miktar girilemez.",
  PRODUCT_NOT_FOUND: "Ürün bulunamadı veya bu mağazaya ait değil.",
  INSUFFICIENT_STOCK: "Stok yetersiz. Çıkış miktarı mevcut stoktan fazla olamaz.",
  STOCK_LIMIT_EXCEEDED: "Stok miktarı izin verilen üst sınırı aşıyor.",
  STOCK_CHANGED:
    "Sayım sırasında stok değişti. Güncel miktarı kontrol edip tekrar deneyin.",
  STOCK_COUNT_COST_REQUIRED:
    "Sayım fazlası için geçerli birim maliyet giriniz.",
  STOCK_VALUATION_REQUIRED:
    "Bu ürün için finansal stok işlemi gereklidir.",
  REASON_REQUIRED: "Stok çıkışı için geçerli bir neden seç.",
  NOTE_REQUIRED: "\"Diğer\" nedeni için en az 3 karakterlik açıklama yaz.",
  NOTE_TOO_LONG: "Açıklama en fazla 300 karakter olabilir.",
};

export const removeReasons: StockMovementReason[] = [
  "DAMAGED",
  "EXPIRED",
  "WASTE",
  "COUNT_CORRECTION",
  "OTHER",
];

export const reasonLabels: Record<StockMovementReason, string> = {
  DAMAGED: "Hasarlı ürün",
  EXPIRED: "Son kullanma tarihi geçmiş",
  WASTE: "Fire",
  COUNT_CORRECTION: "Sayım düzeltmesi",
  OTHER: "Diğer",
};

type BaseInput = {
  storeId: string;
  userId: string;
  productId: string;
  /** Formdan gelen ham metin. Örn. "2,5" veya "10". */
  quantity: string;
  note?: string;
};

export type StockCountInput = BaseInput & {
  expectedQuantity?: string;
  confirmedUnitCost?: string;
};

export type RemoveStockInput = BaseInput & {
  reason: StockMovementReason;
};

export type StockResult = {
  movementId: string;
  stockBefore: string;
  stockAfter: string;
};

function parseQuantity(raw: string, unit: string): Prisma.Decimal {
  const normalized = raw.trim().replace(",", ".");

  if (!/^\d{1,9}(\.\d{1,3})?$/.test(normalized)) {
    throw new StockError("INVALID_QUANTITY");
  }

  const quantity = new Prisma.Decimal(normalized);

  if (quantity.lessThanOrEqualTo(0)) {
    throw new StockError("INVALID_QUANTITY");
  }

  if (unit === "PIECE" && !quantity.isInteger()) {
    throw new StockError("INVALID_UNIT_QUANTITY");
  }

  return quantity;
}

function parseStockCount(raw: string, unit: string): Prisma.Decimal {
  const normalized = raw.trim().replace(",", ".");

  if (!/^\d{1,9}(\.\d{1,3})?$/.test(normalized)) {
    throw new StockError("INVALID_COUNT");
  }

  const quantity = new Prisma.Decimal(normalized);

  if (quantity.greaterThan(MAX_STOCK)) {
    throw new StockError("STOCK_LIMIT_EXCEEDED");
  }

  if (unit === "PIECE" && !quantity.isInteger()) {
    throw new StockError("INVALID_UNIT_QUANTITY");
  }

  return quantity;
}

function cleanNote(note: string | undefined): string | null {
  const value = (note ?? "").trim();

  if (value.length > 300) {
    throw new StockError("NOTE_TOO_LONG");
  }

  return value || null;
}

/** Manuel stok girişi (MANUAL_IN). */
export async function addStock(
  db: PrismaClient,
  input: BaseInput,
): Promise<StockResult> {
  return db.$transaction(async (tx) => {
    await requireOperationalAccounting(tx, input.storeId);

    const product = await tx.product.findFirst({
      where: { id: input.productId, storeId: input.storeId },
      select: { id: true, unit: true },
    });

    if (!product) throw new StockError("PRODUCT_NOT_FOUND");

    const valuedInventory = await tx.inventory.findFirst({
      where: {
        productId: product.id,
        storeId: input.storeId,
        OR: [
          { averageCost: { not: null } },
          { inventoryValue: { not: null } },
        ],
      },
      select: { id: true },
    });

    if (valuedInventory) {
      throw new StockError("STOCK_VALUATION_REQUIRED");
    }


    const quantity = parseQuantity(input.quantity, product.unit);
    const note = cleanNote(input.note);

    // Envanter satırı yoksa 0 ile oluştur.
    await tx.inventory.upsert({
      where: { productId: product.id },
      create: {
        productId: product.id,
        storeId: input.storeId,
        quantity: 0,
      },
      update: {},
    });

    // Koşullu güncelleme: üst sınırı aşmayacaksa artır.
    const updated = await tx.inventory.updateMany({
      where: {
        productId: product.id,
        storeId: input.storeId,
        quantity: { lte: MAX_STOCK.minus(quantity) },
      },
      data: { quantity: { increment: quantity } },
    });

    if (updated.count !== 1) throw new StockError("STOCK_LIMIT_EXCEEDED");

    const inventory = await tx.inventory.findFirstOrThrow({
      where: { productId: product.id, storeId: input.storeId },
      select: { quantity: true },
    });

    const stockAfter = inventory.quantity;
    const stockBefore = stockAfter.minus(quantity);

    const movement = await tx.stockMovement.create({
      data: {
        productId: product.id,
        storeId: input.storeId,
        userId: input.userId,
        type: "MANUAL_IN",
        quantityChange: quantity,
        stockBefore,
        stockAfter,
        note,
      },
      select: { id: true },
    });

    return {
      movementId: movement.id,
      stockBefore: stockBefore.toString(),
      stockAfter: stockAfter.toString(),
    };
  });
}

/** Manuel stok çıkışı (MANUAL_OUT). Stok asla negatife düşmez. */
export async function removeStock(
  db: PrismaClient,
  input: RemoveStockInput,
): Promise<StockResult> {
  return db.$transaction(tx => removeStockInTransaction(tx, input));
}

/** Shared financial core for idempotent, audited waste recording. */
export async function removeStockInTransaction(
  tx: Prisma.TransactionClient,
  input: RemoveStockInput,
): Promise<StockResult> {
  if (!removeReasons.includes(input.reason)) {
    throw new StockError("REASON_REQUIRED");
  }

  const note = cleanNote(input.note);

  if (input.reason === "OTHER" && (!note || note.length < 3)) {
    throw new StockError("NOTE_REQUIRED");
  }

    await requireOperationalAccounting(tx, input.storeId);

    const product = await tx.product.findFirst({
      where: { id: input.productId, storeId: input.storeId },
      select: { id: true, unit: true },
    });

    if (!product) throw new StockError("PRODUCT_NOT_FOUND");

    const valuedInventory = await tx.inventory.findFirst({
      where: {
        productId: product.id,
        storeId: input.storeId,
        OR: [
          { averageCost: { not: null } },
          { inventoryValue: { not: null } },
        ],
      },
      select: { id: true },
    });




    const quantity = parseQuantity(input.quantity, product.unit);

    if (valuedInventory) {
      if (input.reason === "OTHER") {
        throw new StockError("STOCK_VALUATION_REQUIRED");
      }

      const inventory = await tx.inventory.findFirstOrThrow({
        where: {
          productId: product.id,
          storeId: input.storeId,
        },
      });

      if (
        inventory.averageCost === null ||
        inventory.inventoryValue === null
      ) {
        throw new StockError("STOCK_VALUATION_REQUIRED");
      }

      if (inventory.quantity.lt(quantity)) {
        throw new StockError("INSUFFICIENT_STOCK");
      }

      const result = await recordValuedManualStockOut(tx, {
        storeId: input.storeId,
        userId: input.userId,
        productId: product.id,
        quantity,
        reason: input.reason,
        note,
      });

      return {
        movementId: result.movementId,
        stockBefore: result.quantityBefore.toString(),
        stockAfter: result.quantityAfter.toString(),
      };
    }


    // Koşullu güncelleme: yalnızca yeterli stok varsa düşer.
    // Eşzamanlı iki çıkışta ikincisi satır kilidini bekler ve koşulu
    // yeniden değerlendirir, bu yüzden stok negatife düşemez.
    const updated = await tx.inventory.updateMany({
      where: {
        productId: product.id,
        storeId: input.storeId,
        quantity: { gte: quantity },
      },
      data: { quantity: { decrement: quantity } },
    });

    if (updated.count !== 1) throw new StockError("INSUFFICIENT_STOCK");

    const inventory = await tx.inventory.findFirstOrThrow({
      where: { productId: product.id, storeId: input.storeId },
      select: { quantity: true },
    });

    const stockAfter = inventory.quantity;
    const stockBefore = stockAfter.add(quantity);

    const movement = await tx.stockMovement.create({
      data: {
        productId: product.id,
        storeId: input.storeId,
        userId: input.userId,
        type: "MANUAL_OUT",
        reason: input.reason,
        quantityChange: quantity.negated(),
        stockBefore,
        stockAfter,
        note,
      },
      select: { id: true },
    });

    return {
      movementId: movement.id,
      stockBefore: stockBefore.toString(),
      stockAfter: stockAfter.toString(),
    };
}

/** Reconcile inventory to a counted quantity without overwriting concurrent sales. */
export async function setStockCount(
  db: PrismaClient,
  input: StockCountInput,
): Promise<StockResult> {
  return db.$transaction((tx) => setStockCountInTransaction(tx, input));
}

/** Reuse the same valuation/conditional-stock logic in an atomic approved count document. */
export async function setStockCountInTransaction(
  tx: Prisma.TransactionClient,
  input: StockCountInput,
): Promise<StockResult> {
  const note = cleanNote(input.note) ?? "Stok sayımı düzeltmesi";

    await requireOperationalAccounting(tx, input.storeId);

    const product = await tx.product.findFirst({
      where: { id: input.productId, storeId: input.storeId },
      select: { id: true, unit: true },
    });

    if (!product) throw new StockError("PRODUCT_NOT_FOUND");

    const valuedInventory = await tx.inventory.findFirst({
      where: {
        productId: product.id,
        storeId: input.storeId,
        OR: [
          { averageCost: { not: null } },
          { inventoryValue: { not: null } },
        ],
      },
      select: { id: true },
    });




    const countedQuantity = parseStockCount(input.quantity, product.unit);

    if (valuedInventory) {
      const inventory = await tx.inventory.findFirstOrThrow({
        where: {
          productId: product.id,
          storeId: input.storeId,
        },
      });

      if (
        inventory.averageCost === null ||
        inventory.inventoryValue === null
      ) {
        throw new StockError("STOCK_VALUATION_REQUIRED");
      }

      if (!input.expectedQuantity?.trim()) {
        throw new StockError("STOCK_CHANGED");
      }

      const expectedQuantity = parseStockCount(
        input.expectedQuantity,
        product.unit,
      );

      if (!inventory.quantity.eq(expectedQuantity)) {
        throw new StockError("STOCK_CHANGED");
      }

      let confirmedUnitCost: Prisma.Decimal | undefined;

      if (countedQuantity.gt(inventory.quantity)) {
        const raw = (input.confirmedUnitCost ?? "")
          .trim()
          .replace(",", ".");

        if (!/^\d{1,14}(\.\d{1,6})?$/.test(raw)) {
          throw new StockError("STOCK_COUNT_COST_REQUIRED");
        }

        confirmedUnitCost = new Prisma.Decimal(raw);
      }

      const result = await recordValuedStockCount(tx, {
        storeId: input.storeId,
        userId: input.userId,
        productId: product.id,
        expectedQuantity,
        countedQuantity,
        confirmedUnitCost,
        note,
      });

      return {
        movementId: result.movementId,
        stockBefore: result.quantityBefore.toString(),
        stockAfter: result.quantityAfter.toString(),
      };
    }

    const inventory = await tx.inventory.upsert({
      where: { productId: product.id },
      create: {
        productId: product.id,
        storeId: input.storeId,
        quantity: 0,
      },
      update: {},
      select: { quantity: true },
    });

    const stockBefore = inventory.quantity;

    if (input.expectedQuantity !== undefined) {
      const expectedQuantity = parseStockCount(
        input.expectedQuantity,
        product.unit,
      );

      if (!stockBefore.eq(expectedQuantity)) {
        throw new StockError("STOCK_CHANGED");
      }
    }

    const updated = await tx.inventory.updateMany({
      where: {
        productId: product.id,
        storeId: input.storeId,
        quantity: stockBefore,
      },
      data: { quantity: countedQuantity },
    });

    if (updated.count !== 1) {
      throw new StockError("STOCK_CHANGED");
    }

    const movement = await tx.stockMovement.create({
      data: {
        productId: product.id,
        storeId: input.storeId,
        userId: input.userId,
        type: "ADJUSTMENT",
        reason: "COUNT_CORRECTION",
        quantityChange: countedQuantity.minus(stockBefore),
        stockBefore,
        stockAfter: countedQuantity,
        note,
      },
      select: { id: true },
    });

    return {
      movementId: movement.id,
      stockBefore: stockBefore.toString(),
      stockAfter: countedQuantity.toString(),
    };
}
