"use server";

import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { createCashMovement } from "@/lib/cash";
import { MAX_STOCK } from "@/lib/stock";
import { prisma } from "@/lib/prisma";

const MAX_AMOUNT = new Prisma.Decimal("9999999999.99");

type RawPurchaseItem = { productId?: unknown; quantity?: unknown; unitCost?: unknown };
type ValidPurchaseItem = {
  productId: string;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
};

function field(formData: FormData, key: string, maxLength: number) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function parseQuantity(value: unknown) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(",", ".");
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(normalized)) return null;
  const quantity = new Prisma.Decimal(normalized);
  return quantity.greaterThan(0) && quantity.lte(MAX_STOCK) ? quantity : null;
}

function parseMoney(value: unknown, allowZero = false) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(",", ".");
  if (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(normalized)) return null;
  const amount = new Prisma.Decimal(normalized);
  return amount.lte(MAX_AMOUNT) && (allowZero || amount.greaterThan(0))
    ? amount
    : null;
}

function parseItems(raw: string): ValidPurchaseItem[] | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
    return null;
  }

  const parsed: ValidPurchaseItem[] = [];
  const productIds = new Set<string>();
  for (const candidate of value) {
    if (
      typeof candidate !== "object" ||
      candidate === null ||
      Array.isArray(candidate)
    ) {
      return null;
    }
    const item = candidate as RawPurchaseItem;
    if (
      typeof item.productId !== "string" ||
      item.productId.length === 0 ||
      item.productId.length > 200 ||
      productIds.has(item.productId)
    ) {
      return null;
    }
    const quantity = parseQuantity(item.quantity);
    const unitCost = parseMoney(item.unitCost);
    if (!quantity || !unitCost) return null;
    productIds.add(item.productId);
    parsed.push({ productId: item.productId, quantity, unitCost });
  }
  return parsed;
}

export async function createPurchase(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/purchases");
  const supplierId = field(formData, "supplierId", 200);
  const invoiceNumber = field(formData, "invoiceNumber", 100);
  const methodValue = field(formData, "method", 16);
  const items = parseItems(field(formData, "items", 40_000));
  const paidInput = field(formData, "paidAmount", 32);
  const paidAmount = parseMoney(paidInput, true);
  const method =
    methodValue === "CASH" || methodValue === "CARD" ? methodValue : null;
  if (
    !supplierId ||
    !items ||
    !paidAmount ||
    !method ||
    invoiceNumber.length > 100
  ) {
    redirect("/purchases?error=validation");
  }

  let purchaseId: string;
  try {
    purchaseId = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findFirst({
        where: { id: supplierId, storeId: user.storeId, active: true },
        select: { id: true },
      });
      if (!supplier) throw new Error("INVALID_SUPPLIER");

      const products = await tx.product.findMany({
        where: {
          storeId: user.storeId,
          active: true,
          id: { in: items.map((item) => item.productId) },
        },
        select: {
          id: true,
          name: true,
          unit: true,
        },
      });
      if (products.length !== items.length) throw new Error("INVALID_PRODUCTS");

      const productsById = new Map(products.map((product) => [product.id, product]));
      const purchaseItems = items.map((item) => {
        const product = productsById.get(item.productId);
        if (!product) throw new Error("INVALID_PRODUCTS");
        if (product.unit === "PIECE" && !item.quantity.isInteger()) {
          throw new Error("INVALID_UNIT_QUANTITY");
        }
        const lineTotal = item.unitCost.mul(item.quantity).toDecimalPlaces(2);
        return {
          product,
          quantity: item.quantity,
          unitCost: item.unitCost,
          lineTotal,
        };
      });
      const total = purchaseItems
        .reduce((sum, item) => sum.add(item.lineTotal), new Prisma.Decimal(0))
        .toDecimalPlaces(2);
      if (total.lessThanOrEqualTo(0) || total.greaterThan(MAX_AMOUNT)) {
        throw new Error("INVALID_TOTAL");
      }
      if (paidAmount.greaterThan(total)) throw new Error("PAYMENT_TOO_LARGE");

      const purchase = await tx.purchase.create({
        data: {
          storeId: user.storeId,
          supplierId,
          userId: user.id,
          invoiceNumber: invoiceNumber || null,
          total,
          paidAmount,
          items: {
            create: purchaseItems.map(({ product, quantity, unitCost, lineTotal }) => ({
              productId: product.id,
              productName: product.name,
              unit: product.unit,
              quantity,
              unitCost,
              lineTotal,
            })),
          },
        },
        select: { id: true },
      });

      for (const item of purchaseItems) {
        await tx.inventory.upsert({
          where: { productId: item.product.id },
          create: {
            productId: item.product.id,
            storeId: user.storeId,
            quantity: 0,
          },
          update: {},
        });
        const updated = await tx.inventory.updateMany({
          where: {
            productId: item.product.id,
            storeId: user.storeId,
            quantity: { lte: MAX_STOCK.minus(item.quantity) },
          },
          data: { quantity: { increment: item.quantity } },
        });
        if (updated.count !== 1) throw new Error("STOCK_LIMIT_EXCEEDED");

        const inventory = await tx.inventory.findFirst({
          where: { productId: item.product.id, storeId: user.storeId },
          select: { quantity: true },
        });
        if (!inventory) throw new Error("INVALID_PRODUCTS");
        const stockAfter = inventory.quantity;

        const priceUpdated = await tx.product.updateMany({
          where: { id: item.product.id, storeId: user.storeId, active: true },
          data: { purchasePrice: item.unitCost },
        });
        if (priceUpdated.count !== 1) throw new Error("INVALID_PRODUCTS");

        await tx.stockMovement.create({
          data: {
            productId: item.product.id,
            storeId: user.storeId,
            userId: user.id,
            purchaseId: purchase.id,
            type: "PURCHASE",
            quantityChange: item.quantity,
            stockBefore: stockAfter.minus(item.quantity),
            stockAfter,
            note: invoiceNumber ? `Fatura: ${invoiceNumber}` : `Alış: ${purchase.id}`,
          },
        });
      }

      const supplierUpdated = await tx.supplier.updateMany({
        where: {
          id: supplierId,
          storeId: user.storeId,
          active: true,
          balance: { lte: MAX_AMOUNT.minus(total) },
        },
        data: { balance: { increment: total } },
      });
      if (supplierUpdated.count !== 1) throw new Error("SUPPLIER_BALANCE_LIMIT");
      const balanceAfterPurchase = await tx.supplier.findFirst({
        where: { id: supplierId, storeId: user.storeId },
        select: { balance: true },
      });
      if (!balanceAfterPurchase) throw new Error("INVALID_SUPPLIER");
      await tx.supplierLedgerEntry.create({
        data: {
          storeId: user.storeId,
          supplierId,
          purchaseId: purchase.id,
          userId: user.id,
          type: "PURCHASE",
          amount: total,
          balanceAfter: balanceAfterPurchase.balance,
          note: invoiceNumber || null,
        },
      });

      if (paidAmount.greaterThan(0)) {
        const paymentUpdated = await tx.supplier.updateMany({
          where: { id: supplierId, storeId: user.storeId, balance: { gte: paidAmount } },
          data: { balance: { decrement: paidAmount } },
        });
        if (paymentUpdated.count !== 1) throw new Error("SUPPLIER_BALANCE_LIMIT");
        const balanceAfterPayment = await tx.supplier.findFirst({
          where: { id: supplierId, storeId: user.storeId },
          select: { balance: true },
        });
        if (!balanceAfterPayment) throw new Error("INVALID_SUPPLIER");
        const paymentEntry = await tx.supplierLedgerEntry.create({
          data: {
            storeId: user.storeId,
            supplierId,
            purchaseId: purchase.id,
            userId: user.id,
            type: "PAYMENT",
            amount: paidAmount.negated(),
            balanceAfter: balanceAfterPayment.balance,
            method,
            note: invoiceNumber ? `Ödeme · ${invoiceNumber}` : "Alış faturası ödemesi",
          },
          select: { id: true },
        });
        await createCashMovement(tx, {
          storeId: user.storeId,
          userId: user.id,
          type: "SUPPLIER_PAYMENT",
          method,
          amount: paidAmount.negated(),
          supplierLedgerEntryId: paymentEntry.id,
          note: invoiceNumber ? `Ödeme · ${invoiceNumber}` : "Alış faturası ödemesi",
        });
      }
      return purchase.id;
    });
  } catch (error) {
    const errorCodes: Record<string, string> = {
      INVALID_SUPPLIER: "supplier",
      INVALID_PRODUCTS: "products",
      INVALID_UNIT_QUANTITY: "quantity",
      INVALID_TOTAL: "total",
      PAYMENT_TOO_LARGE: "payment",
      STOCK_LIMIT_EXCEEDED: "stock",
      SUPPLIER_BALANCE_LIMIT: "balance",
      CASH_SESSION_REQUIRED: "session",
    };
    const code = error instanceof Error ? errorCodes[error.message] : undefined;
    if (code) redirect(`/purchases?error=${code}`);
    throw error;
  }

  revalidatePath("/purchases");
  revalidatePath("/suppliers");
  revalidatePath(`/suppliers/${supplierId}`);
  redirect(`/purchases?created=${encodeURIComponent(purchaseId)}`);
}
