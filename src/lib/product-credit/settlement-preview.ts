import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { calculateProductCreditPriceDifference } from "./price-difference";
import { allocateProductCredit } from "./allocation";

export async function previewProductCreditSettlement(tx: Prisma.TransactionClient, storeId: string, customerId: string, selections: readonly { id: string; quantity: string }[]) {
  if (!selections.length || selections.length > 1000 || new Set(selections.map(s => s.id)).size !== selections.length) throw new Error("PRODUCT_CREDIT_INVALID_SELECTION");
  const lines = await tx.productCreditLine.findMany({
    where: { storeId, customerId, id: { in: selections.map(s => s.id) }, remainingQuantity: { gt: 0 }, saleItem: { sale: { storeId, customerId }, product: { storeId } } },
    include: { saleItem: { include: { product: true } } },
  });
  if (lines.length !== selections.length) throw new Error("PRODUCT_CREDIT_INVALID_SELECTION");
  const byId = new Map(lines.map(l => [l.id, l]));
  const max = new Prisma.Decimal("9999999999.99");
  let collectedAmount = new Prisma.Decimal(0);
  let originalAmount = new Prisma.Decimal(0);
  const items = selections.map(s => {
    const line = byId.get(s.id)!;
    const product = line.saleItem.product;
    if (!/^\d{1,9}(?:\.\d{1,3})?$/.test(s.quantity) || !product.active || product.unit !== line.saleItem.unit || !product.salePrice.gt(0)) throw new Error("PRODUCT_CREDIT_INVALID_PRICE_OR_QUANTITY");
    const quantity = new Prisma.Decimal(s.quantity);
    if (product.unit === "PIECE" && !quantity.isInteger()) throw new Error("PRODUCT_CREDIT_INVALID_QUANTITY");
    const allocation = allocateProductCredit(line.remainingQuantity, line.remainingOriginalAmount, quantity);
    const amount = quantity.mul(product.salePrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (!amount.gt(0) || amount.gt(max)) throw new Error("PRODUCT_CREDIT_INVALID_TOTAL");
    collectedAmount = collectedAmount.plus(amount);
    originalAmount = originalAmount.plus(allocation.originalAmount);
    if (collectedAmount.gt(max) || originalAmount.gt(max)) throw new Error("PRODUCT_CREDIT_INVALID_TOTAL");
    const originalVatRate = line.saleItem.vatRate;
    const adjustment = calculateProductCreditPriceDifference(allocation.originalAmount, amount, originalVatRate);
    return { creditLineId: line.id, quantity, unitPrice: product.salePrice, collectedAmount: amount, originalVatRate, adjustment, ...allocation };
  });
  const quoteFingerprint = createHash("sha256").update(JSON.stringify([
    storeId, customerId,
    items.map(i => [i.creditLineId, i.quantity.toFixed(3), i.unitPrice.toFixed(2), i.originalVatRate.toFixed(2), i.originalAmount.toFixed(2), i.remainingQuantity.toFixed(3), i.remainingOriginalAmount.toFixed(2)]).sort((a,b) => a[0].localeCompare(b[0])),
  ])).digest("hex");
  return { items, collectedAmount, originalAmount, difference: collectedAmount.minus(originalAmount), quoteFingerprint };
}
