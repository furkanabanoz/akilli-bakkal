import { Prisma } from "@/generated/prisma/client";

export function allocateProductCredit(
  remainingQuantity: Prisma.Decimal,
  remainingOriginalAmount: Prisma.Decimal,
  quantity: Prisma.Decimal,
) {
  if (!remainingQuantity.isFinite() || !remainingOriginalAmount.isFinite() || !quantity.isFinite()
    || !remainingQuantity.gt(0) || remainingQuantity.decimalPlaces() > 3
    || remainingOriginalAmount.lt(0) || remainingOriginalAmount.decimalPlaces() > 2
    || !quantity.gt(0) || quantity.gt(remainingQuantity) || quantity.decimalPlaces() > 3) {
    throw new Error("PRODUCT_CREDIT_INVALID_ALLOCATION");
  }
  const originalAmount = quantity.eq(remainingQuantity)
    ? remainingOriginalAmount
    : remainingOriginalAmount.mul(quantity).div(remainingQuantity).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return {
    originalAmount,
    remainingQuantity: remainingQuantity.minus(quantity),
    remainingOriginalAmount: remainingOriginalAmount.minus(originalAmount),
  };
}
