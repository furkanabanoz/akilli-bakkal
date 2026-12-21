import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { getSupplierPrices } from "@/lib/supplier-prices";

export async function estimatePurchasePlan(
  storeId: string,
  candidates: { productId: string; quantity: string }[],
  budget: string | null,
  now: Date,
) {
  const prices = await getSupplierPrices(storeId, candidates.map(item => item.productId), new Date(+now - 90 * 86_400_000));
  const cheapest = new Map<string, (typeof prices)[number]>();
  for (const price of prices) {
    if (!cheapest.has(price.productId)) cheapest.set(price.productId, price);
  }
  const zero = new Prisma.Decimal(0);
  const limit = budget === null ? null : new Prisma.Decimal(budget);
  let total = zero;
  const lines = candidates.map(candidate => {
    const price = cheapest.get(candidate.productId) ?? null;
    const estimated = price
      ? new Prisma.Decimal(price.netUnitCost).mul(candidate.quantity).toDecimalPlaces(2)
      : null;
    const fits = estimated !== null && (limit === null || total.plus(estimated).lte(limit));
    if (fits) total = total.plus(estimated);
    return { ...candidate, price, estimated, fits };
  });
  return { lines, total };
}
