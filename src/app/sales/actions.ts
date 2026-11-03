
"use server";

import { requireUser } from "@/lib/auth-guard";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type CartItem = {
  productId: string;
  quantity: number;
};

type CheckoutResult =
  | {
      success: true;
      saleId: string;
      total: string;
    }
  | {
      success: false;
      error: string;
    };

const MAX_QUANTITY = 10000;
const MAX_AMOUNT = new Prisma.Decimal("9999999999.99");

export async function completeSale(
  items: CartItem[],
  paymentMethod: "CASH" | "CARD",
): Promise<CheckoutResult> {
  const user = await requireUser();

  if (paymentMethod !== "CASH" && paymentMethod !== "CARD") {
    return { success: false, error: "Ödeme yöntemi geçersiz." };
  }

  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    return { success: false, error: "Sepet boş veya geçersiz." };
  }

  const quantities = new Map<string, number>();

  for (const item of items) {
    if (
      !item ||
      typeof item.productId !== "string" ||
      item.productId.length === 0 ||
      item.productId.length > 200 ||
      typeof item.quantity !== "number" ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0 ||
      item.quantity > MAX_QUANTITY ||
      Math.round(item.quantity * 1000) !== item.quantity * 1000
    ) {
      return { success: false, error: "Sepette geçersiz ürün veya miktar var." };
    }

    const newQuantity = (quantities.get(item.productId) ?? 0) + item.quantity;

    if (
      !Number.isFinite(newQuantity) ||
      newQuantity > MAX_QUANTITY ||
      Math.round(newQuantity * 1000) !== newQuantity * 1000
    ) {
      return { success: false, error: "Ürün miktarı izin verilen sınırı aşıyor." };
    }

    quantities.set(item.productId, newQuantity);
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({
        where: {
          storeId: user.storeId,
          active: true,
          id: { in: [...quantities.keys()] },
        },
        include: { inventory: true },
      });

      if (products.length !== quantities.size) {
        throw new Error("INVALID_PRODUCTS");
      }

      const saleItems = [];
      let total = new Prisma.Decimal(0);

      for (const product of products) {
        const quantity = quantities.get(product.id)!;

        if (product.unit === "PIECE" && !Number.isInteger(quantity)) {
          throw new Error("INVALID_UNIT_QUANTITY");
        }

        if (!product.inventory) {
          throw new Error("MISSING_INVENTORY");
        }

        const quantityDecimal = new Prisma.Decimal(quantity);

        if (product.inventory.quantity.lessThan(quantityDecimal)) {
          throw new Error("INSUFFICIENT_STOCK");
        }

        if (
          product.purchasePrice.lessThan(0) ||
          product.salePrice.lessThanOrEqualTo(0) ||
          product.vatRate.lessThan(0) ||
          product.vatRate.greaterThan(100)
        ) {
          throw new Error("INVALID_PRICE");
        }

        const lineTotal = product.salePrice
          .mul(quantityDecimal)
          .toDecimalPlaces(2);

        total = total.add(lineTotal);

        if (total.greaterThan(MAX_AMOUNT)) {
          throw new Error("SALE_TOTAL_TOO_LARGE");
        }

        saleItems.push({
          productId: product.id,
          productName: product.name,
          unit: product.unit,
          vatRate: product.vatRate,
          quantity: quantityDecimal,
          unitPrice: product.salePrice,
          unitCost: product.purchasePrice,
          lineTotal,
        });
      }

      total = total.toDecimalPlaces(2);

      const sale = await tx.sale.create({
        data: {
          storeId: user.storeId,
          userId: user.id,
          paymentMethod,
          total,
          items: {
            create: saleItems,
          },
        },
      });

      for (const item of saleItems) {
        const updated = await tx.inventory.updateMany({
          where: {
            productId: item.productId,
            storeId: user.storeId,
            quantity: { gte: item.quantity },
          },
          data: {
            quantity: { decrement: item.quantity },
          },
        });

        if (updated.count !== 1) {
          throw new Error("INSUFFICIENT_STOCK");
        }

        const inventory = await tx.inventory.findFirst({
          where: {
            productId: item.productId,
            storeId: user.storeId,
          },
          select: { quantity: true },
        });

        if (!inventory) {
          throw new Error("MISSING_INVENTORY");
        }

        const stockAfter = inventory.quantity;
        const stockBefore = stockAfter.add(item.quantity);

        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            storeId: user.storeId,
            userId: user.id,
            saleId: sale.id,
            type: "SALE",
            quantityChange: item.quantity.negated(),
            stockBefore,
            stockAfter,
            note: `Satış: ${sale.id}`,
          },
        });
      }

      return {
        id: sale.id,
        total: total.toFixed(2),
      };
    });

    return {
      success: true,
      saleId: result.id,
      total: result.total,
    };
  } catch (error) {
    if (error instanceof Error) {
      const errors: Record<string, string> = {
        INVALID_PRODUCTS: "Sepetteki bir ürün artık satışta değil.",
        MISSING_INVENTORY: "Bir ürünün stok kaydı bulunamadı.",
        INSUFFICIENT_STOCK: "Stok miktarı yetersiz. Ürünleri kontrol edin.",
        INVALID_UNIT_QUANTITY: "Adet olarak satılan ürünlerde küsuratlı miktar kullanılamaz.",
        INVALID_PRICE: "Ürünün fiyat veya KDV bilgisi geçersiz.",
        SALE_TOTAL_TOO_LARGE: "Satış tutarı izin verilen üst sınırı aşıyor.",
      };

      if (errors[error.message]) {
        return {
          success: false,
          error: errors[error.message],
        };
      }
    }

    console.error("Satış kaydetme hatası:", error);

    return {
      success: false,
      error: "Satış kaydedilemedi. Lütfen tekrar deneyin.",
    };
  }
}
