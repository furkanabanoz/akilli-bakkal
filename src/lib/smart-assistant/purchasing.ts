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
  const groups = new Map<string, { id: string; name: string; count: number; total: Prisma.Decimal }>();
  const lines = candidates.map(candidate => {
    const price = cheapest.get(candidate.productId) ?? null;
    const estimated = price
      ? new Prisma.Decimal(price.netUnitCost).mul(candidate.quantity).toDecimalPlaces(2)
      : null;
    const fits = estimated !== null && (limit === null || total.plus(estimated).lte(limit));
    if (fits && price && estimated !== null) {
      total = total.plus(estimated);
      const group = groups.get(price.supplierId) ?? { id: price.supplierId, name: price.supplierName, count: 0, total: zero };
      group.count += 1;
      group.total = group.total.plus(estimated);
      groups.set(group.id, group);
    }
    return { ...candidate, price, estimated, fits };
  });
  return { lines, total, remainingBudget: limit === null ? null : limit.minus(total), groups: [...groups.values()] };
}

export async function planCriticalPurchases(
  storeId: string,
  lowStock: Awaited<ReturnType<typeof getDashboardStock>>["lowStock"],
  policy: { leadTimeDays?: number; safetyStock?: string },
  budget: string | null,
  now: Date,
  maxRows = 8,
) {
  if (!lowStock.length) return { rows: [], plan: null };
  const { rows } = await getInventoryInsights(prisma, storeId, {
    page: 1, productIds: lowStock.map(({ product }) => product.id), ...policy,
  }, now);
  const byProduct = new Map(rows.map(row => [row.product.id, row]));
  const ranked = lowStock.flatMap(({ product }) => {
    const row = byProduct.get(product.id);
    return row ? [row] : [];
  }).sort((a, b) => {
    const empty = Number(b.product.inventory?.quantity.lte(0) ?? false) - Number(a.product.inventory?.quantity.lte(0) ?? false);
    if (empty) return empty;
    const aDays = a.insight?.coverDays;
    const bDays = b.insight?.coverDays;
    if (aDays == null || bDays == null) return Number(aDays == null) - Number(bDays == null) || a.product.id.localeCompare(b.product.id);
    return new Prisma.Decimal(aDays).cmp(bDays) || a.product.id.localeCompare(b.product.id);
  }).slice(0, maxRows);
  const candidates = ranked.flatMap(({ product, insight }) => {
    const quantity = insight?.recommendedQuantity;
    return quantity && quantity !== "0" ? [{ productId: product.id, quantity }] : [];
  });
  const plan = candidates.length ? await estimatePurchasePlan(storeId, candidates, budget, now) : null;
  return { rows: ranked, plan };
}
