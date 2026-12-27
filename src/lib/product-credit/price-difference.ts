import { Prisma } from "@/generated/prisma/client";

export function calculateProductCreditPriceDifference(original: Prisma.Decimal, collected: Prisma.Decimal, vatRate: Prisma.Decimal) {
  if (![original, collected, vatRate].every(v => v.isFinite()) || original.lt(0) || collected.lte(0) || original.decimalPlaces() > 2 || collected.decimalPlaces() > 2 || vatRate.lt(0) || vatRate.gt(100) || vatRate.decimalPlaces() > 2) {
    throw new Error("PRODUCT_CREDIT_INVALID_PRICE_DIFFERENCE");
  }
  const gross = collected.minus(original);
  const net = gross.mul(100).div(new Prisma.Decimal(100).plus(vatRate)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return { gross, net, vat: gross.minus(net) };
}
