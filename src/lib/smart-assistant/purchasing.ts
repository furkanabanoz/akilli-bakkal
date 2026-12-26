import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { getSupplierPrices } from "@/lib/supplier-prices";
import type { getDashboardStock } from "@/lib/dashboard-stock";
import { prisma } from "@/lib/prisma";
import { getInventoryInsights } from "@/lib/inventory-insights-query";
import { choosePurchaseOptions } from "./decision";
import { getProductsDemand } from "./demand-query";
import { resolveProductDecision } from "./product-decision";
import type Decimal from "decimal.js";

export async function estimatePurchasePlan(
  storeId: string,
  candidates: { productId: string; quantity: string }[],
  budget: string | null,
  now: Date,
) {
  const prices = await getSupplierPrices(storeId, candidates.map(item => item.productId), new Date(+now - 90 * 86_400_000), now);
  const cheapest = new Map<string, (typeof prices)[number]>();
  for (const price of prices) {
    try {
      const cost = new Prisma.Decimal(price.netUnitCost);
      if (!cost.isFinite() || !cost.gt(0)) continue;
      if (!cheapest.has(price.productId)) {
        cheapest.set(price.productId, price);
      }
    } catch {
      continue;
    }
  }
  const zero = new Prisma.Decimal(0);
  let limit: Prisma.Decimal | null = null;
  let invalidBudget = false;

  if (budget !== null) {
    try {
      limit = new Prisma.Decimal(budget);
      invalidBudget = !limit.isFinite() || limit.lt(0) ||
        limit.gt("9999999999.99") || limit.decimalPlaces() > 2;
    } catch {
      invalidBudget = true;
    }
  }
  let total = zero;
  let allocated = zero;
  const groups = new Map<string, { id: string; name: string; count: number; total: Prisma.Decimal }>();
  const lines = candidates.map(candidate => {
    const price = cheapest.get(candidate.productId) ?? null;
    let estimated: Prisma.Decimal | null = null;
    let budgetCost: Prisma.Decimal | null = null;
    let gross: Prisma.Decimal | null = null;

    if (price) {
      try {
        const unitCost = new Prisma.Decimal(price.netUnitCost);
        const quantity = new Prisma.Decimal(candidate.quantity);

        if (unitCost.isFinite() && unitCost.gt(0) &&
            quantity.isFinite() && quantity.gt(0) &&
            quantity.lt("100000000") &&
            quantity.decimalPlaces() <= 3) {
          estimated = unitCost.mul(quantity).toDecimalPlaces(2);
          budgetCost = unitCost.plus("0.0000005").mul(quantity)
            .toDecimalPlaces(2, Prisma.Decimal.ROUND_CEIL);
        }
      } catch {
        estimated = null;
        budgetCost = null;
      }

      if (budgetCost !== null && price.vatRate != null) {
        try {
          const vat = new Prisma.Decimal(price.vatRate);
          if (vat.isFinite() && vat.gte(0) && vat.lte(100)) {
            gross = budgetCost.mul(vat.div(100).plus(1))
              .toDecimalPlaces(2, Prisma.Decimal.ROUND_CEIL);
          }
        } catch {
          gross = null;
        }
      }
    }

    const fits = !invalidBudget && estimated !== null && budgetCost !== null &&
      estimated.isFinite() && estimated.gte(0) &&
      budgetCost.isFinite() && budgetCost.gt(0) &&
      (limit === null || allocated.plus(budgetCost).lte(limit));
    if (fits && price && estimated !== null && budgetCost !== null) {
      allocated = allocated.plus(budgetCost);
      total = total.plus(estimated);
      const group = groups.get(price.supplierId) ?? { id: price.supplierId, name: price.supplierName, count: 0, total: zero };
      group.count += 1;
      group.total = group.total.plus(estimated);
      groups.set(group.id, group);
    }
    return { ...candidate, price, estimated, budgetCost, gross, fits };
  });
  return { lines, total, invalidBudget, remainingBudget: invalidBudget || limit === null ? null : limit.minus(allocated), groups: [...groups.values()] };
}

export async function planCriticalPurchases(
  storeId: string,
  lowStock: Awaited<ReturnType<typeof getDashboardStock>>["lowStock"],
  policy: { leadTimeDays?: number; safetyStock?: string },
  budget: string | null,
  now: Date,
  maxRows = 24,
  adjustment = 0,
) {
  if (!lowStock.length) return { rows: [], plan: null };
  const { rows, demands } = await prisma.$transaction(async tx => {
    const { rows } = await getInventoryInsights(tx, storeId, {
      page: 1, pageSize: lowStock.length, productIds: lowStock.map(({ product }) => product.id), ...policy,
    }, now);
    const demands = await getProductsDemand(
      storeId, rows.map(row => row.product.id), now, tx,
    );
    return { rows, demands };
  }, { isolationLevel: "RepeatableRead" });

  const resolvedRows = rows.map(row => {
    const resolved = resolveProductDecision(
      row, demands.get(row.product.id) ?? null, policy,
    );

    return {
      ...row,
      demandSource: resolved.source,
      stockDecision: resolved.decision,
      purchaseQuantity: resolved.purchaseQuantity,
    };
  });

  const byProduct = new Map(
    resolvedRows.map(row => [row.product.id, row])
  );
  const ranked = lowStock.flatMap(({ product }) => {
    const row = byProduct.get(product.id);
    return row ? [row] : [];
  }).sort((a, b) => {
    const empty = Number(b.product.inventory?.quantity.lte(0) ?? false) - Number(a.product.inventory?.quantity.lte(0) ?? false);
    if (empty) return empty;
    const aDays = a.stockDecision?.coverDays;
    const bDays = b.stockDecision?.coverDays;
    if (aDays == null || bDays == null) return Number(aDays == null) - Number(bDays == null) || a.product.id.localeCompare(b.product.id);
    return new Prisma.Decimal(aDays).cmp(bDays) || a.product.id.localeCompare(b.product.id);
  }).slice(0, maxRows);
  const candidates = ranked.flatMap(({ product, purchaseQuantity }) => {
    const quantity = purchaseQuantity;
    if (!quantity || quantity === "0") return [];
    const adjusted = new Prisma.Decimal(quantity).mul(new Prisma.Decimal(adjustment).div(100).plus(1))
      .toDecimalPlaces(product.unit === "PIECE" ? 0 : 3, adjustment < 0 ? Prisma.Decimal.ROUND_FLOOR : Prisma.Decimal.ROUND_CEIL);
    return adjusted.gt(0) && adjusted.lt("100000000") ? [{ productId: product.id, quantity: adjusted.toString() }] : [];
  });
  const plan = candidates.length ? await estimatePurchasePlan(storeId, candidates, budget, now) : null;
  return { rows: ranked, plan };
}

export function coordinatePurchasePlans(
  rows: Awaited<ReturnType<typeof planCriticalPurchases>>["rows"],
  plan: Awaited<ReturnType<typeof estimatePurchasePlan>>,
  netLimit: Decimal | null,
  grossLimit: Decimal | null,
  leadTimeDays: number | undefined,
  catalogRisk?: ReadonlySet<string>,
) {
  const risk = new Map(rows.map(({ product, stockDecision }) => [
    product.id,
    Boolean(product.inventory?.quantity.lte(0) ||
      (leadTimeDays !== undefined && stockDecision?.critical)),
  ]));
  if (plan.invalidBudget) return choosePurchaseOptions([], netLimit, grossLimit);

  const counts = new Map<string, number>();
  for (const line of plan.lines) {
    counts.set(line.productId, (counts.get(line.productId) ?? 0) + 1);
  }

  return choosePurchaseOptions(plan.lines.flatMap((line, index) => line.budgetCost === null || counts.get(line.productId) !== 1 ? [] : [{
    id: line.productId, net: line.budgetCost.toString(), gross: line.gross?.toString() ?? null,
    priority: plan.lines.length - index, critical: catalogRisk ? catalogRisk.has(line.productId) : risk.get(line.productId) ?? false,
  }]), netLimit, grossLimit);
}
