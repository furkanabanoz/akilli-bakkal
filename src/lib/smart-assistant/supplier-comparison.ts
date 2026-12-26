import Decimal from "decimal.js";

type QuotedPrice = { productId: string; supplierId: string; netUnitCost: string };
type Delivery = { dated: number; onTime: number; averageDays: number | null };

export const supplierComparisonPolicy = { priceWeight: 60, deliveryWeight: 40, minDatedOrders: 3 } as const;

export function compareSupplierOptions<T extends QuotedPrice>(
  prices: readonly T[],
  performance: ReadonlyMap<string, Delivery>,
) {
  const grouped = new Map<string, T[]>();
  for (const price of prices) {
    const cost = new Decimal(price.netUnitCost);
    if (!cost.isFinite() || !cost.gt(0)) continue;
    const rows = grouped.get(price.productId) ?? [];
    rows.push(price);
    grouped.set(price.productId, rows);
  }

  return [...grouped.values()].filter(rows => rows.length > 1).flatMap(rows => {
    const cheapest = Decimal.min(...rows.map(row => row.netUnitCost));
    const highest = Decimal.max(...rows.map(row => row.netUnitCost));
    const ranked = rows.map(row => {
      const delivery = performance.get(row.supplierId);
      const cost = new Decimal(row.netUnitCost);
      const saving = highest.minus(cost);
      const score = delivery && delivery.dated >= supplierComparisonPolicy.minDatedOrders
        ? cheapest.div(cost).mul(supplierComparisonPolicy.priceWeight)
          .plus(new Decimal(delivery.onTime).div(delivery.dated).mul(supplierComparisonPolicy.deliveryWeight))
        : null;
      return { row, delivery, cost, saving, savingPercent: saving.div(highest).mul(100), score };
    }).sort((a, b) => {
      if (a.score !== null && b.score === null) return -1;
      if (a.score === null && b.score !== null) return 1;
      return (a.score && b.score ? b.score.cmp(a.score) : 0) || a.cost.cmp(b.cost) ||
        a.row.supplierId.localeCompare(b.row.supplierId);
    });

    return ranked.map((entry, index) => ({
      ...entry,
      suggested: index === 0 && entry.score !== null && ranked[1].score !== null,
    }));
  });
}
