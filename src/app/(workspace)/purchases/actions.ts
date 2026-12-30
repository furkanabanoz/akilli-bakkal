"use server";

import { assertCommercialWrite } from "@/lib/saas/tenant-access";


import { recordValuedPurchaseStock } from "@/lib/accounting/stock-service";


import "server-only";
import { createHash } from "node:crypto";
import { requireOperationalAccounting } from "@/lib/accounting/status";
import { applyProcurementReceipt, lockProcurementOrder } from "@/lib/procurement";

import { Prisma } from "@/generated/prisma/client";
import type { SupplierPaymentChannel } from "@/generated/prisma/client";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { createCashMovement } from "@/lib/cash";
import { MAX_STOCK } from "@/lib/stock";
import { postPurchaseAccounting } from "@/lib/accounting/purchases";
import { postSupplierPaymentAccounting } from "@/lib/accounting/supplier-payment";

import { calculatePurchaseLine } from "@/lib/accounting/purchase-calculator";
import { calculatePackagePurchase, packageBaseQuantity } from "@/lib/packaging";

import { prisma } from "@/lib/prisma";

const MAX_AMOUNT = new Prisma.Decimal("9999999999.99");

type RawPurchaseItem = {
  packageId?: unknown;
  productId?: unknown;
  quantity?: unknown;
  unitCost?: unknown;
  vatRate?: unknown;
  priceIncludesVat?: unknown;
  discountAmount?: unknown;
};
type ValidPurchaseItem = {
  packageId?: string;
  productId: string;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  vatRate: Prisma.Decimal | null;
  priceIncludesVat: boolean | null;
  discountAmount: Prisma.Decimal;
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

function parseVatRate(value: unknown) {
  const rate = parseMoney(value, true);
  return rate !== null && rate.lte(100) ? rate : null;
}

function parseInvoiceDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }

  return date;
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
    if (item.packageId !== undefined && (typeof item.packageId !== "string" || !item.packageId || item.packageId.length > 200)) return null;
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
    const vatRate =
      item.vatRate === undefined
        ? null
        : parseVatRate(item.vatRate);

    const priceIncludesVat =
      typeof item.priceIncludesVat === "boolean"
        ? item.priceIncludesVat
        : null;

    const discountAmount =
      item.discountAmount === undefined
        ? new Prisma.Decimal(0)
        : parseMoney(item.discountAmount, true);

    if (
      (item.vatRate !== undefined && vatRate === null) ||
      (item.priceIncludesVat !== undefined && priceIncludesVat === null) ||
      !discountAmount
    ) {
      return null;
    }

    productIds.add(item.productId);

    parsed.push({
      ...(typeof item.packageId === "string" ? { packageId: item.packageId } : {}),
      productId: item.productId,
      quantity,
      unitCost,
      vatRate,
      priceIncludesVat,
      discountAmount,
    });
  }
  return parsed;
}

export async function createPurchase(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/purchases");
  const supplierId = field(formData, "supplierId", 200);
  const orderId = field(formData, "orderId", 200);
  const invoiceNumber = field(formData, "invoiceNumber", 100);
  const purchaseErrorPath = (code: string) => orderId
    ? `/purchases?error=${code}&order=${encodeURIComponent(orderId)}`
    : `/purchases?error=${code}`;
  const invoiceDateInput = field(formData, "invoiceDate", 32);
  const dueDateInput = field(formData, "dueDate", 32);

  const invoiceDate = invoiceDateInput
    ? parseInvoiceDate(invoiceDateInput)
    : null;

  const dueDate = dueDateInput
    ? parseInvoiceDate(dueDateInput)
    : null;

  if (
    (invoiceDateInput && !invoiceDate) ||
    (dueDateInput && !dueDate) ||
    (dueDate && !invoiceDate) ||
    (invoiceDate && dueDate && dueDate < invoiceDate)
  ) {
    redirect(purchaseErrorPath("date"));
  }

  const methodValue = field(formData, "method", 16);
  const channelValue = field(formData, "paymentChannel", 32);

  const paymentChannel: SupplierPaymentChannel | null =
    channelValue === "CASH" ||
    channelValue === "BANK_TRANSFER" ||
    channelValue === "DEBIT_CARD" ||
    channelValue === "CREDIT_CARD"
      ? channelValue
      : null;

  if (channelValue && !paymentChannel) {
    redirect(purchaseErrorPath("validation"));
  }

  const items = parseItems(field(formData, "items", 40_000));
  const paidInput = field(formData, "paidAmount", 32);
  const paidAmount = parseMoney(paidInput, true);
  const method =
    paymentChannel === "CASH"
      ? "CASH"
      : paymentChannel === "DEBIT_CARD" ||
        paymentChannel === "CREDIT_CARD"
        ? "CARD"
        : paymentChannel === "BANK_TRANSFER"
          ? null
          : methodValue === "CASH" || methodValue === "CARD"
            ? methodValue
            : null;
  if (
    !supplierId ||
    !items ||
    !paidAmount ||
    (!method && !paymentChannel) ||
    invoiceNumber.length > 100 || (orderId && !invoiceNumber)
  ) {
    redirect(purchaseErrorPath("validation"));
  }

  const idempotencyKey = formData.get("idempotencyKey");
  if (typeof idempotencyKey !== "string" || !/^[a-zA-Z0-9_-]{16,128}$/.test(idempotencyKey)) {
    redirect(purchaseErrorPath("validation"));
  }

  const requestFingerprint = createHash("sha256")
    .update(JSON.stringify({
      supplierId,
      ...(orderId ? { orderId } : {}),
      invoiceNumber,
      invoiceDate,
      dueDate,
      method,
      paymentChannel,
      paidAmount: paidAmount.toString(),
      items: [...items].sort((a, b) =>
        a.productId.localeCompare(b.productId)
      ),
    }))
    .digest("hex");

  let purchaseId: string;
  try {
    purchaseId = await prisma.$transaction(async (tx) => {
      const accounting = await requireOperationalAccounting(tx, user.storeId);
      if (orderId) await lockProcurementOrder(tx, user.storeId, orderId);

      const existing = await tx.purchase.findUnique({
        where: {
          storeId_idempotencyKey: {
            storeId: user.storeId,
            idempotencyKey,
          },
        },
        select: {
          id: true,
          requestFingerprint: true,
        },
      });

      if (existing) {
        if (existing.requestFingerprint !== requestFingerprint) {
          throw new Error("IDEMPOTENCY_CONFLICT");
        }

        return existing.id;
      }

      await assertCommercialWrite(tx, user.storeId, "SUPPLIERS");
      // The order row is locked above; retries with the original key already returned.
      if (orderId && await tx.purchase.findFirst({
        where: { storeId: user.storeId, supplierId, invoiceNumber, procurementReceipt: { orderId } },
        select: { id: true },
      })) throw new Error("DUPLICATE_ORDER_INVOICE");

      const supplier = await tx.supplier.findFirst({
        where: { id: supplierId, storeId: user.storeId, active: true },
        select: { id: true },
      });
      if (!supplier) throw new Error("INVALID_SUPPLIER");

      // The store valuation lock is already held, so concurrent purchase
      // submissions cannot both pass this check. Preserve original-key retries
      // and the independent purchase-order receipt workflow.
      if (!orderId && invoiceNumber && invoiceDate) {
        // Equality rather than ILIKE: %, _ and backslashes in invoice numbers
        // are literal characters, not patterns.
        const duplicate = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Purchase" WHERE "storeId"=${user.storeId}
            AND "supplierId"=${supplierId} AND "invoiceDate"=${invoiceDate}
            AND lower("invoiceNumber")=lower(${invoiceNumber}) LIMIT 1
        `;
        if (duplicate.length) throw new Error("DUPLICATE_STANDALONE_INVOICE");
      }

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
          purchasePrice: true,
          salePrice: true,
          packages: { where: { storeId: user.storeId, active: true }, select: { id: true, name: true, baseQuantity: true, baseUnitSnapshot: true } },
        },
      });
      if (products.length !== items.length) throw new Error("INVALID_PRODUCTS");

      const productsById = new Map(products.map((product) => [product.id, product]));
      const purchaseItems = items.map((item) => {
        const product = productsById.get(item.productId);
        if (!product) throw new Error("INVALID_PRODUCTS");
        const selectedPackage = item.packageId ? product.packages.find(pack => pack.id === item.packageId) : undefined;
        if (item.packageId && (!selectedPackage || selectedPackage.baseUnitSnapshot !== product.unit)) throw new Error("INVALID_PRODUCTS");
        const quantity = selectedPackage ? new Prisma.Decimal(packageBaseQuantity(item.quantity.toString(), selectedPackage.baseQuantity.toString(), product.unit).toString()) : item.quantity;
        const unitCost = selectedPackage ? item.unitCost.div(selectedPackage.baseQuantity).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP) : item.unitCost;
        if (unitCost.lte(0) || unitCost.gt(MAX_AMOUNT)) throw new Error("INVALID_TOTAL");
        if (product.unit === "PIECE" && !quantity.isInteger()) {
          throw new Error("INVALID_UNIT_QUANTITY");
        }
        const hasTaxDetails =
          item.vatRate !== null &&
          item.priceIncludesVat !== null;

        if (
          !hasTaxDetails &&
          (
            item.vatRate !== null ||
            item.priceIncludesVat !== null ||
            item.discountAmount.gt(0)
          )
        ) {
          throw new Error("INVALID_TAX_DETAILS");
        }

        const calculated = hasTaxDetails && selectedPackage
          ? calculatePackagePurchase({ count: item.quantity.toString(), factor: selectedPackage.baseQuantity.toString(), baseUnit: product.unit,
              packageUnitCost: item.unitCost.toString(), vatRate: item.vatRate!.toString(), priceIncludesVat: item.priceIncludesVat!, discountAmount: item.discountAmount.toString() })
          : hasTaxDetails
          ? calculatePurchaseLine({
              quantity: item.quantity,
              unitCost: item.unitCost,
              vatRate: item.vatRate!,
              priceIncludesVat: item.priceIncludesVat!,
              discountAmount: item.discountAmount,
            })
          : null;

        return {
          product,
          quantity,
          unitCost,
          ...(selectedPackage ? { packageId: selectedPackage.id, packageName: selectedPackage.name, packageQuantity: item.quantity,
            packageUnitCost: item.unitCost, packageFactor: selectedPackage.baseQuantity } : {}),
          lineTotal: calculated?.lineTotal ??
            item.unitCost.mul(item.quantity).toDecimalPlaces(2),
          vatRate: item.vatRate,
          priceIncludesVat: item.priceIncludesVat,
          netAmount: calculated?.netAmount ?? null,
          vatAmount: calculated?.vatAmount ?? null,
          discountAmount: item.discountAmount,
        };
      });
      const total = purchaseItems
        .reduce((sum, item) => sum.add(item.lineTotal), new Prisma.Decimal(0))
        .toDecimalPlaces(2);
      if (orderId) await applyProcurementReceipt(tx, user.storeId, orderId, supplierId, purchaseItems);
      if (total.lessThanOrEqualTo(0) || total.greaterThan(MAX_AMOUNT)) {
        throw new Error("INVALID_TOTAL");
      }
      if (paidAmount.greaterThan(total)) throw new Error("PAYMENT_TOO_LARGE");

      const completeTaxDetails = purchaseItems.every(
        (item) => item.netAmount !== null &&
          item.vatAmount !== null
      );

      const hasAnyTaxDetails = purchaseItems.some(
        (item) => item.netAmount !== null
      );

      if (
        accounting.accountingStatus === "ACTIVE" &&
        !completeTaxDetails
      ) {
        throw new Error("INVALID_TAX_DETAILS");
      }

      if (hasAnyTaxDetails && !completeTaxDetails) {
        throw new Error("INVALID_TAX_DETAILS");
      }

      const sumAmount = (
        values: (Prisma.Decimal | null)[]
      ) => values.reduce<Prisma.Decimal>(
        (sum, value) => sum.plus(value ?? 0),
        new Prisma.Decimal(0)
      );

      const netAmount = completeTaxDetails
        ? sumAmount(purchaseItems.map(i => i.netAmount))
        : null;

      const vatAmount = completeTaxDetails
        ? sumAmount(purchaseItems.map(i => i.vatAmount))
        : null;

      const discountAmount = completeTaxDetails
        ? sumAmount(purchaseItems.map(i => i.discountAmount))
        : null;

      if (
        completeTaxDetails &&
        paidAmount.gt(0) &&
        !paymentChannel
      ) {
        throw new Error("INVALID_PAYMENT_CHANNEL");
      }

      const purchase = await tx.purchase.create({
        data: {
          storeId: user.storeId,
          supplierId,
          userId: user.id,
          invoiceNumber: invoiceNumber || null,
          invoiceDate,
          dueDate,
          idempotencyKey,
          requestFingerprint,
          ...(orderId ? { procurementReceipt: { create: { orderId } } } : {}),
          netAmount,
          vatAmount,
          discountAmount,
          total,
          paidAmount,
          items: {
            create: purchaseItems.map(({ product, ...item }) => ({
              productId: product.id,
              productName: product.name,
              unit: product.unit,
              ...item,
            })),
          },
        },
        select: { id: true },
      });

      for (const item of purchaseItems) {
        const nextPurchasePrice = (item.netAmount !== null ? item.netAmount.div(item.quantity) : item.unitCost)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        const recordPriceChange = async (averageCost: Prisma.Decimal | null) => {
          if (item.product.purchasePrice.eq(nextPurchasePrice)) return;
          await tx.auditEvent.create({ data: {
            storeId: user.storeId, actorUserId: user.id, action: `PRODUCT_PRICE:${item.product.id}`,
            details: JSON.stringify({
              previousPurchase: item.product.purchasePrice.toFixed(2), nextPurchase: nextPurchasePrice.toFixed(2),
              previousSale: item.product.salePrice.toFixed(2), nextSale: item.product.salePrice.toFixed(2),
              averageCost: averageCost?.toString() ?? null, reason: "Alış faturası", purchaseId: purchase.id,
            }),
          } });
        };
        const existingInventory = await tx.inventory.findFirst({
          where: {
            productId: item.product.id,
            storeId: user.storeId,
          },
          select: {
            quantity: true,
            averageCost: true,
            inventoryValue: true,
          },
        });

        if (
          accounting.accountingStatus === "ACTIVE" &&
          (
            !existingInventory ||
            existingInventory.averageCost === null ||
            existingInventory.inventoryValue === null
          )
        ) {
          throw new Error("STOCK_OPENING_VALUATION_REQUIRED");
        }

        if (
          existingInventory &&
          (
            existingInventory.averageCost !== null ||
            existingInventory.inventoryValue !== null
          )
        ) {
          if (
            existingInventory.averageCost === null ||
            existingInventory.inventoryValue === null
          ) {
            throw new Error("STOCK_VALUE_MISMATCH");
          }

          if (item.netAmount === null) {
            throw new Error("INVALID_TAX_DETAILS");
          }

          if (
            existingInventory.quantity.plus(item.quantity).gt(MAX_STOCK)
          ) {
            throw new Error("STOCK_LIMIT_EXCEEDED");
          }

          const valuation = await recordValuedPurchaseStock(tx, {
            storeId: user.storeId,
            userId: user.id,
            productId: item.product.id,
            purchaseId: purchase.id,
            quantity: item.quantity,
            netAmount: item.netAmount,
            note: invoiceNumber
              ? `Fatura: ${invoiceNumber}`
              : `Alis: ${purchase.id}`,
          });

          const priceUpdated = await tx.product.updateMany({
            where: {
              id: item.product.id,
              storeId: user.storeId,
              active: true,
            },
            data: {
              purchasePrice: nextPurchasePrice,
            },
          });

          if (priceUpdated.count !== 1) {
            throw new Error("INVALID_PRODUCTS");
          }
          await recordPriceChange(valuation.averageCost);

          continue;
        }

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
            averageCost: null,
            inventoryValue: null,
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
          data: {
            purchasePrice: nextPurchasePrice,
          },
        });
        if (priceUpdated.count !== 1) throw new Error("INVALID_PRODUCTS");
        await recordPriceChange(null);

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

      if (completeTaxDetails) {
        await postPurchaseAccounting(tx, {
          storeId: user.storeId,
          userId: user.id,
          purchaseId: purchase.id,
        });
      }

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
            paymentChannel,
            note: invoiceNumber ? `Ödeme · ${invoiceNumber}` : "Alış faturası ödemesi",
          },
          select: { id: true },
        });
        if (completeTaxDetails && paymentChannel) {
          await postSupplierPaymentAccounting(tx, {
            storeId: user.storeId,
            userId: user.id,
            ledgerEntryId: paymentEntry.id,
            supplierId,
            amount: paidAmount,
            channel: paymentChannel,
          });
        }

        if (
          method &&
          (paymentChannel === null || paymentChannel === "CASH")
        ) {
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
      }
      return purchase.id;
    });
  } catch (error) {
    const errorCodes: Record<string, string> = {
      PACKAGE_INVALID_COUNT: "packageQuantity",
      PACKAGE_INVALID_FACTOR: "products",
      PACKAGE_STOCK_LIMIT: "stock",
      PACKAGE_INVALID_PRICE: "validation",
      SAAS_READ_ONLY: "subscription",
      SAAS_MODULE_UNAVAILABLE: "subscription",
      ACCOUNTING_TRANSITION_IN_PROGRESS: "accountingTransition",
      ACCOUNTING_PERIOD_CLOSED: "closedPeriod",
      INVALID_SUPPLIER: "supplier",
      INVALID_PROCUREMENT_ORDER: "order",
      DUPLICATE_ORDER_INVOICE: "orderInvoice",
      DUPLICATE_STANDALONE_INVOICE: "existingInvoice",
      PROCUREMENT_QUANTITY_CONFLICT: "orderQuantity",
      IDEMPOTENCY_CONFLICT: "duplicate",
      INVALID_PRODUCTS: "products",
      INVALID_UNIT_QUANTITY: "quantity",
      INVALID_TOTAL: "total",
      INVALID_TAX_DETAILS: "tax",
      STOCK_OPENING_VALUATION_REQUIRED: "openingValuation",
      INVALID_PURCHASE_AMOUNT: "validation",
      INVALID_PURCHASE_LINE: "validation",
      INVALID_PURCHASE_DISCOUNT: "tax",
      PURCHASE_AMOUNT_LIMIT: "total",
      INVALID_PURCHASE_ITEMS: "products",
      INVALID_PURCHASE_TOTAL: "total",

      INVALID_PAYMENT_CHANNEL: "payment",

      PAYMENT_TOO_LARGE: "payment",
      STOCK_LIMIT_EXCEEDED: "stock",
      SUPPLIER_BALANCE_LIMIT: "balance",
      CASH_SESSION_REQUIRED: "session",
    };
    const code = error instanceof Error ? errorCodes[error.message] : undefined;
    if (code) redirect(purchaseErrorPath(code));
    throw error;
  }

  revalidatePath("/purchases");
  if (orderId) revalidatePath("/purchases/orders");
  revalidatePath("/accounting");
  revalidatePath("/reports");
  revalidatePath("/");

  revalidatePath("/suppliers");
  revalidatePath(`/suppliers/${supplierId}`);
  redirect(`/purchases?created=${encodeURIComponent(purchaseId)}`);
}
