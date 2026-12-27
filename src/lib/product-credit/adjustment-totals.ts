import { Prisma } from "@/generated/prisma/client";
import { calculateProductCreditPriceDifference } from "./price-difference";

export function summarizeProductCreditAdjustments(items: readonly { originalAmount: Prisma.Decimal; collectedAmount: Prisma.Decimal; originalVatRate: Prisma.Decimal }[]) {
  const zero = () => new Prisma.Decimal(0);
  const increase = { gross: zero(), net: zero(), vat: zero() };
  const decrease = { gross: zero(), net: zero(), vat: zero() };
  for (const item of items) {
    const difference = calculateProductCreditPriceDifference(item.originalAmount, item.collectedAmount, item.originalVatRate);
    const target = difference.gross.lt(0) ? decrease : increase;
    target.gross = target.gross.plus(difference.gross.abs());
    target.net = target.net.plus(difference.net.abs());
    target.vat = target.vat.plus(difference.vat.abs());
  }
  return { increase, decrease, netGrossDifference: increase.gross.minus(decrease.gross), requiresDocument: increase.gross.gt(0) || decrease.gross.gt(0) };
}
