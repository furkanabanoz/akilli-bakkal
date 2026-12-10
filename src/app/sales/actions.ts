
"use server";

import { createHash } from "crypto";
import { requireRole, requireUser } from "@/lib/auth-guard";
import { createCashMovement } from "@/lib/cash";
import { Prisma } from "@/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { MAX_STOCK } from "@/lib/stock";
import { prisma } from "@/lib/prisma";

type CartItem = {
  productId: string;
  quantity: number;
};

type StoredSale = {
  id: string;
  userId: string;
  requestFingerprint: string | null;
  total: Prisma.Decimal;
  subtotal: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  changeDue: Prisma.Decimal;
  items: {
    productName: string;
    quantity: Prisma.Decimal;
    unit: string;
    unitPrice: Prisma.Decimal;
    lineTotal: Prisma.Decimal;
  }[];
};

type CheckoutResult =
  | {
      success: true;
      saleId: string;
      total: string;
      subtotal: string;
      discountTotal: string;
      changeDue: string;
      items: {
        productName: string;
        quantity: string;
        unit: string;
        unitPrice: string;
        lineTotal: string;
      }[];
    }
  | {
      success: false;
      error: string;
    };

const MAX_QUANTITY = 10000;
const MAX_AMOUNT = new Prisma.Decimal("9999999999.99");

function formatStoredSale(
  sale: StoredSale,
  userId: string,
  requestFingerprint: string,
): CheckoutResult {
  if (sale.userId !== userId || sale.requestFingerprint !== requestFingerprint) {
    return {
      success: false,
      error: "Bu satış anahtarı farklı bir işlem için kullanılmış.",
    };
  }

  return {
    success: true,
    saleId: sale.id,
    total: sale.total.toFixed(2),
    subtotal: sale.subtotal.toFixed(2),
    discountTotal: sale.discountTotal.toFixed(2),
    changeDue: sale.changeDue.toFixed(2),
    items: sale.items.map((item) => ({
      productName: item.productName,
      quantity: item.quantity.toString(),
      unit: item.unit,
      unitPrice: item.unitPrice.toFixed(2),
      lineTotal: item.lineTotal.toFixed(2),
    })),
  };
}

function isUniqueConstraintError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

export async function completeSale(
  idempotencyKey: string,
  items: CartItem[],
  paymentMethod: "CASH" | "CARD" | "CREDIT",
  customerId?: string,
  discountInput = "0",
  cashReceivedInput = "",
): Promise<CheckoutResult> {
  const user = await requireUser();
  if (
    typeof idempotencyKey !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      idempotencyKey,
    )
  ) {
    return { success: false, error: "Satış isteği geçersiz. Tekrar deneyin." };
  }

  if (
    paymentMethod !== "CASH" &&
    paymentMethod !== "CARD" &&
    paymentMethod !== "CREDIT"
  ) {
    return { success: false, error: "Ödeme yöntemi geçersiz." };
  }
  const discountAmount = parseAmount(discountInput, true);
  if (!discountAmount) {
    return { success: false, error: "İndirim tutarı geçersiz." };
  }
  const cashReceived =
    paymentMethod === "CASH" ? parseAmount(cashReceivedInput, true) : null;
  if (paymentMethod === "CASH" && !cashReceived) {
    return { success: false, error: "Alınan nakit tutarını girin." };
  }
  if (
    (paymentMethod === "CREDIT" &&
      (typeof customerId !== "string" ||
        customerId.length === 0 ||
        customerId.length > 200)) ||
    (paymentMethod !== "CREDIT" && customerId !== undefined)
  ) {
    return {
      success: false,
      error: "Veresiye satışı için geçerli bir müşteri seçin.",
    };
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

  const requestFingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        items: [...quantities.entries()]
          .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
          .map(([productId, quantity]) => [
            productId,
            new Prisma.Decimal(quantity).toFixed(3),
          ]),
        paymentMethod,
        customerId: customerId ?? null,
        discount: discountAmount.toFixed(2),
        cashReceived: cashReceived?.toFixed(2) ?? null,
      }),
    )
    .digest("hex");

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existingSale = await tx.sale.findUnique({
        where: {
          storeId_idempotencyKey: {
            storeId: user.storeId,
            idempotencyKey,
          },
        },
        select: {
          id: true,
          userId: true,
          requestFingerprint: true,
          total: true,
          subtotal: true,
          discountTotal: true,
          changeDue: true,
          items: {
            select: {
              productName: true,
              quantity: true,
              unit: true,
              unitPrice: true,
              lineTotal: true,
            },
          },
        },
      });
      if (existingSale) {
        return formatStoredSale(existingSale, user.id, requestFingerprint);
      }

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

      const customer =
        paymentMethod === "CREDIT"
          ? await tx.customer.findFirst({
              where: {
                id: customerId,
                storeId: user.storeId,
                active: true,
              },
              select: { id: true },
            })
          : null;
      if (paymentMethod === "CREDIT" && !customer) {
        throw new Error("INVALID_CUSTOMER");
      }

      const saleItems = [];
      let subtotal = new Prisma.Decimal(0);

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

        subtotal = subtotal.add(lineTotal);

        if (subtotal.greaterThan(MAX_AMOUNT)) {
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
          discountAmount: new Prisma.Decimal(0),
        });
      }

      subtotal = subtotal.toDecimalPlaces(2);
      if (discountAmount.greaterThan(subtotal)) {
        throw new Error("DISCOUNT_EXCEEDS_TOTAL");
      }

      let remainingDiscount = discountAmount;
      let remainingGross = subtotal;
      for (let index = 0; index < saleItems.length; index += 1) {
        const item = saleItems[index];
        const allocatedDiscount =
          index === saleItems.length - 1
            ? remainingDiscount
            : Prisma.Decimal.min(
                remainingDiscount
                  .mul(item.lineTotal)
                  .div(remainingGross)
                  .toDecimalPlaces(2),
                item.lineTotal,
                remainingDiscount,
              );
        item.discountAmount = allocatedDiscount;
        item.lineTotal = item.lineTotal.sub(allocatedDiscount);
        remainingDiscount = remainingDiscount.sub(allocatedDiscount);
        remainingGross = remainingGross.sub(
          item.lineTotal.add(allocatedDiscount),
        );
      }
      if (!remainingDiscount.isZero()) {
        throw new Error("DISCOUNT_ALLOCATION_FAILED");
      }
      const total = saleItems
        .reduce((sum, item) => sum.add(item.lineTotal), new Prisma.Decimal(0))
        .toDecimalPlaces(2);
      if (total.greaterThan(MAX_AMOUNT)) throw new Error("SALE_TOTAL_TOO_LARGE");
      if (
        paymentMethod === "CASH" &&
        cashReceived &&
        cashReceived.lessThan(total)
      ) {
        throw new Error("INSUFFICIENT_CASH");
      }
      const changeDue =
        paymentMethod === "CASH" && cashReceived
          ? cashReceived.sub(total)
          : new Prisma.Decimal(0);

      const sale = await tx.sale.create({
        data: {
          storeId: user.storeId,
          userId: user.id,
          customerId: customer?.id ?? null,
          paymentMethod,
          total,
          subtotal,
          discountTotal: discountAmount,
          cashReceived,
          changeDue,
          idempotencyKey,
          requestFingerprint,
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

      if (customer) {
        const updated = await tx.customer.updateMany({
          where: {
            id: customer.id,
            storeId: user.storeId,
            active: true,
            balance: { lte: MAX_AMOUNT.minus(total) },
          },
          data: { balance: { increment: total } },
        });
        if (updated.count !== 1) {
          throw new Error("CUSTOMER_CREDIT_LIMIT");
        }

        const customerBalance = await tx.customer.findFirst({
          where: { id: customer.id, storeId: user.storeId },
          select: { balance: true },
        });
        if (!customerBalance) {
          throw new Error("INVALID_CUSTOMER");
        }

        await tx.customerLedgerEntry.create({
          data: {
            storeId: user.storeId,
            customerId: customer.id,
            saleId: sale.id,
            userId: user.id,
            type: "CREDIT_SALE",
            amount: total,
            balanceAfter: customerBalance.balance,
            method: "CREDIT",
            note: `Veresiye satış ${sale.id}`,
          },
        });
      }

      if (paymentMethod !== "CREDIT" && total.greaterThan(0)) {
        await createCashMovement(tx, {
          storeId: user.storeId,
          userId: user.id,
          type: "SALE",
          method: paymentMethod,
          amount: total,
          saleId: sale.id,
          note: `Satış ${sale.id}`,
        });
      }

      return {
        success: true as const,
        saleId: sale.id,
        total: total.toFixed(2),
        subtotal: subtotal.toFixed(2),
        discountTotal: discountAmount.toFixed(2),
        changeDue: changeDue.toFixed(2),
        items: saleItems.map((item) => ({
          productName: item.productName,
          quantity: item.quantity.toString(),
          unit: item.unit,
          unitPrice: item.unitPrice.toFixed(2),
          lineTotal: item.lineTotal.toFixed(2),
        })),
      };
    });

    return result;
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const existingSale = await prisma.sale.findUnique({
        where: {
          storeId_idempotencyKey: {
            storeId: user.storeId,
            idempotencyKey,
          },
        },
        select: {
          id: true,
          userId: true,
          requestFingerprint: true,
          total: true,
          subtotal: true,
          discountTotal: true,
          changeDue: true,
          items: {
            select: {
              productName: true,
              quantity: true,
              unit: true,
              unitPrice: true,
              lineTotal: true,
            },
          },
        },
      });
      if (existingSale) {
        return formatStoredSale(existingSale, user.id, requestFingerprint);
      }
    }

    if (error instanceof Error) {
      const errors: Record<string, string> = {
        INVALID_PRODUCTS: "Sepetteki bir ürün artık satışta değil.",
        MISSING_INVENTORY: "Bir ürünün stok kaydı bulunamadı.",
        INSUFFICIENT_STOCK: "Stok miktarı yetersiz. Ürünleri kontrol edin.",
        INVALID_UNIT_QUANTITY: "Adet olarak satılan ürünlerde küsuratlı miktar kullanılamaz.",
        INVALID_PRICE: "Ürünün fiyat veya KDV bilgisi geçersiz.",
        SALE_TOTAL_TOO_LARGE: "Satış tutarı izin verilen üst sınırı aşıyor.",
        DISCOUNT_EXCEEDS_TOTAL: "İndirim satış ara toplamını aşamaz.",
        DISCOUNT_ALLOCATION_FAILED: "İndirim kalemlere dağıtılamadı.",
        INSUFFICIENT_CASH: "Alınan nakit satış toplamından az olamaz.",
        INVALID_CUSTOMER: "Müşteri bulunamadı veya artık veresiye satışa uygun değil.",
        CUSTOMER_CREDIT_LIMIT: "Müşteri bakiyesi izin verilen üst sınırı aşıyor.",
        CASH_SESSION_REQUIRED: "Satış almadan önce kasa oturumu açın.",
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

    function parseAmount(value: string, allowZero = false) {
      const normalized = value.trim().replace(",", ".");
      if (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(normalized)) return null;
      const amount = new Prisma.Decimal(normalized);
      return amount.lte(MAX_AMOUNT) && (allowZero || amount.greaterThan(0))
        ? amount
        : null;
    }

    function parseReturnQuantity(value: FormDataEntryValue | null) {
      if (typeof value !== "string") return null;
      const normalized = value.trim().replace(",", ".");
      if (!/^(0|[1-9]\d{0,8})(\.\d{1,3})?$/.test(normalized)) return null;
      const quantity = new Prisma.Decimal(normalized);
      return quantity.lte(MAX_QUANTITY) ? quantity : null;
    }

    async function reverseSale(
      formData: FormData,
      user: Awaited<ReturnType<typeof requireUser>>,
      type: "RETURN" | "CANCELLATION",
    ) {
      const saleIdValue = formData.get("saleId");
      const saleId = typeof saleIdValue === "string" ? saleIdValue : "";
      const pageValue = formData.get("page");
      const pageSuffix =
        typeof pageValue === "string" && /^[1-9]\d{0,5}$/.test(pageValue)
          ? `&page=${pageValue}`
          : "";
      const noteValue = formData.get("note");
      const note = typeof noteValue === "string" ? noteValue.trim().slice(0, 300) : "";
      const methodValue = formData.get("method");
      const requestedMethod =
        methodValue === "CASH" || methodValue === "CARD" || methodValue === "CREDIT"
          ? methodValue
          : null;

      if (
        !saleId ||
        saleId.length > 200 ||
        (type === "CANCELLATION" && note.length < 3)
      ) {
        redirect("/sales/history?error=validation");
      }

      const itemIds = formData
        .getAll("saleItemId")
        .filter((value): value is string => typeof value === "string");
      if (itemIds.length === 0 || itemIds.length > 100 || new Set(itemIds).size !== itemIds.length) {
        redirect("/sales/history?error=items");
      }

      const requestedItems = new Map<string, Prisma.Decimal>();
      if (type === "RETURN") {
        for (const itemId of itemIds) {
          if (!itemId || itemId.length > 200) redirect("/sales/history?error=items");
          const quantity = parseReturnQuantity(formData.get(`quantity_${itemId}`));
          if (!quantity) redirect("/sales/history?error=quantity");
          if (quantity.greaterThan(0)) requestedItems.set(itemId, quantity);
        }
        if (requestedItems.size === 0) redirect("/sales/history?error=items");
      }

      let returnId: string;
      try {
        returnId = await prisma.$transaction(async (tx) => {
          const locked = await tx.sale.updateMany({
            where: {
              id: saleId,
              storeId: user.storeId,
              status: { in: ["COMPLETED", "PARTIALLY_RETURNED"] },
            },
            data: { returnVersion: { increment: 1 } },
          });
          if (locked.count !== 1) throw new Error("SALE_NOT_RETURNABLE");

          const sale = await tx.sale.findFirst({
            where: { id: saleId, storeId: user.storeId },
            include: {
              items: true,
              returns: { include: { items: true } },
            },
          });
          if (!sale) throw new Error("SALE_NOT_FOUND");
          const method =
            sale.paymentMethod === "CREDIT"
              ? "CREDIT"
              : type === "CANCELLATION"
                ? sale.paymentMethod
                : requestedMethod;
          if (!method || (sale.paymentMethod === "CREDIT" && method !== "CREDIT")) {
            throw new Error("INVALID_REFUND_METHOD");
          }

          const returnItems: {
            saleItemId: string;
            productId: string;
            productName: string;
            quantity: Prisma.Decimal;
            lineTotal: Prisma.Decimal;
          }[] = [];
          let total = new Prisma.Decimal(0);
          for (const saleItem of sale.items) {
            const alreadyReturned = sale.returns
              .flatMap((saleReturn) => saleReturn.items)
              .filter((item) => item.saleItemId === saleItem.id);
            const returnedQuantity = alreadyReturned.reduce(
              (sum, item) => sum.add(item.quantity),
              new Prisma.Decimal(0),
            );
            const returnedValue = alreadyReturned.reduce(
              (sum, item) => sum.add(item.lineTotal),
              new Prisma.Decimal(0),
            );
            const remainingQuantity = saleItem.quantity.sub(returnedQuantity);
            if (remainingQuantity.lessThanOrEqualTo(0)) continue;
            const quantity =
              type === "CANCELLATION"
                ? remainingQuantity
                : requestedItems.get(saleItem.id) ?? new Prisma.Decimal(0);
            if (quantity.isZero()) continue;
            if (quantity.greaterThan(remainingQuantity)) {
              throw new Error("RETURN_QUANTITY_EXCEEDED");
            }
            if (saleItem.unit === "PIECE" && !quantity.isInteger()) {
              throw new Error("INVALID_UNIT_QUANTITY");
            }
            const remainingValue = saleItem.lineTotal.sub(returnedValue);
            const lineTotal = quantity.equals(remainingQuantity)
              ? remainingValue
              : Prisma.Decimal.min(
                  saleItem.lineTotal
                    .mul(quantity)
                    .div(saleItem.quantity)
                    .toDecimalPlaces(2),
                  remainingValue,
                );
            if (lineTotal.lessThanOrEqualTo(0)) {
              throw new Error("INVALID_RETURN_AMOUNT");
            }
            total = total.add(lineTotal);
            returnItems.push({
              saleItemId: saleItem.id,
              productId: saleItem.productId,
              productName: saleItem.productName,
              quantity,
              lineTotal,
            });
          }
          if (returnItems.length === 0 || total.greaterThan(MAX_AMOUNT)) {
            throw new Error("INVALID_RETURN_AMOUNT");
          }

          const saleReturn = await tx.saleReturn.create({
            data: {
              storeId: user.storeId,
              saleId: sale.id,
              userId: user.id,
              type,
              method,
              total,
              note: note || null,
              items: {
                create: returnItems.map(({ saleItemId, productName, quantity, lineTotal }) => ({
                  saleItemId,
                  productName,
                  quantity,
                  lineTotal,
                })),
              },
            },
            select: { id: true },
          });

          for (const item of returnItems) {
            await tx.inventory.upsert({
              where: { productId: item.productId },
              create: {
                productId: item.productId,
                storeId: user.storeId,
                quantity: 0,
              },
              update: {},
            });
            const updated = await tx.inventory.updateMany({
              where: {
                productId: item.productId,
                storeId: user.storeId,
                quantity: { lte: MAX_STOCK.minus(item.quantity) },
              },
              data: { quantity: { increment: item.quantity } },
            });
            if (updated.count !== 1) throw new Error("STOCK_LIMIT_EXCEEDED");
            const inventory = await tx.inventory.findFirst({
              where: { productId: item.productId, storeId: user.storeId },
              select: { quantity: true },
            });
            if (!inventory) throw new Error("INVALID_PRODUCTS");
            await tx.stockMovement.create({
              data: {
                productId: item.productId,
                storeId: user.storeId,
                userId: user.id,
                saleId: sale.id,
                saleReturnId: saleReturn.id,
                type: "RETURN",
                quantityChange: item.quantity,
                stockBefore: inventory.quantity.sub(item.quantity),
                stockAfter: inventory.quantity,
                note: type === "CANCELLATION" ? "Satış iptali" : "Satış iadesi",
              },
            });
          }

          if (sale.paymentMethod === "CREDIT") {
            if (!sale.customerId) throw new Error("INVALID_CUSTOMER");
            const balanceUpdated = await tx.customer.updateMany({
              where: {
                id: sale.customerId,
                storeId: user.storeId,
                balance: { gte: MAX_AMOUNT.negated().add(total) },
              },
              data: { balance: { decrement: total } },
            });
            if (balanceUpdated.count !== 1) throw new Error("CUSTOMER_CREDIT_LIMIT");
            const customer = await tx.customer.findFirst({
              where: { id: sale.customerId, storeId: user.storeId },
              select: { balance: true },
            });
            if (!customer) throw new Error("INVALID_CUSTOMER");
            await tx.customerLedgerEntry.create({
              data: {
                storeId: user.storeId,
                customerId: sale.customerId,
                saleId: sale.id,
                saleReturnId: saleReturn.id,
                userId: user.id,
                type: "SALE_RETURN",
                amount: total.negated(),
                balanceAfter: customer.balance,
                method: "CREDIT",
                note: type === "CANCELLATION" ? "Veresiye satış iptali" : "Veresiye satış iadesi",
              },
            });
          } else {
            if (method !== "CASH" && method !== "CARD") {
              throw new Error("INVALID_REFUND_METHOD");
            }
            await createCashMovement(tx, {
              storeId: user.storeId,
              userId: user.id,
              type: "RETURN",
              method,
              amount: total.negated(),
              saleReturnId: saleReturn.id,
              note: type === "CANCELLATION" ? "Satış iptali" : "Satış iadesi",
            });
          }

          const returnedAfterThis = sale.returns.flatMap((entry) => entry.items);
          const fullyReturned = sale.items.every((saleItem) => {
            const previousQuantity = returnedAfterThis
              .filter((item) => item.saleItemId === saleItem.id)
              .reduce((sum, item) => sum.add(item.quantity), new Prisma.Decimal(0));
            const currentQuantity =
              returnItems.find((item) => item.saleItemId === saleItem.id)?.quantity ??
              new Prisma.Decimal(0);
            return previousQuantity.add(currentQuantity).equals(saleItem.quantity);
          });
          await tx.sale.updateMany({
            where: { id: sale.id, storeId: user.storeId },
            data: {
              status:
                type === "CANCELLATION"
                  ? "VOIDED"
                  : fullyReturned
                    ? "RETURNED"
                    : "PARTIALLY_RETURNED",
            },
          });
          return saleReturn.id;
        });
      } catch (error) {
        const errors: Record<string, string> = {
          SALE_NOT_RETURNABLE: "sale",
          SALE_NOT_FOUND: "sale",
          INVALID_REFUND_METHOD: "method",
          RETURN_QUANTITY_EXCEEDED: "quantity",
          INVALID_UNIT_QUANTITY: "quantity",
          INVALID_RETURN_AMOUNT: "amount",
          STOCK_LIMIT_EXCEEDED: "stock",
          INVALID_PRODUCTS: "stock",
          INVALID_CUSTOMER: "customer",
          CUSTOMER_CREDIT_LIMIT: "balance",
          CASH_SESSION_REQUIRED: "session",
        };
        const code = error instanceof Error ? errors[error.message] : undefined;
        if (code) redirect(`/sales/history?error=${code}`);
        throw error;
      }

      revalidatePath("/sales/history");
      revalidatePath("/reports");
      revalidatePath("/cash");
      revalidatePath("/customers");
      redirect(
        `/sales/history?reversed=${encodeURIComponent(returnId)}${pageSuffix}`,
      );
    }

    export async function returnSale(formData: FormData) {
      const user = await requireRole(["OWNER", "MANAGER"]);
      await reverseSale(formData, user, "RETURN");
    }

    export async function cancelSale(formData: FormData) {
      const user = await requireRole(["OWNER", "MANAGER"]);
      await reverseSale(formData, user, "CANCELLATION");
    }
