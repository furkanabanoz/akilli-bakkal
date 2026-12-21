import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { getSupplierPrices } from "@/lib/supplier-prices";
import type { getDashboardStock } from "@/lib/dashboard-stock";
import { prisma } from "@/lib/prisma";
import { getInventoryInsights } from "@/lib/inventory-insights-query";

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

export async function planCriticalPurchases(
  storeId: string,
  lowStock: Awaited<ReturnType<typeof getDashboardStock>>["lowStock"],
  policy: { leadTimeDays?: number; safetyStock?: string },
  budget: string | null,
  now: Date,
) {
  if (!lowStock.length) return { rows: [], plan: null };
  const { rows } = await getInventoryInsights(prisma, storeId, {
    page: 1, productIds: lowStock.map(({ product }) => product.id), ...policy,
  }, now);
  const byProduct = new Map(rows.map(row => [row.product.id, row]));
  const ranked = lowStock.flatMap(({ product }) => {
    const row = byProduct.get(product.id);
    return row ? [row] : [];
  });
  const candidates = ranked.flatMap(({ product, insight }) => {
    const quantity = insight?.recommendedQuantity;
    return quantity && quantity !== "0" ? [{ productId: product.id, quantity }] : [];
  });
  const plan = candidates.length ? await estimatePurchasePlan(storeId, candidates, budget, now) : null;
  return { rows: ranked, plan };
}
