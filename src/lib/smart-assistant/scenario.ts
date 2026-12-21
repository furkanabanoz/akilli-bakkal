import Decimal from "decimal.js";

export function simulateMargin(netSales: string, grossProfit: string, priceChange: string, costChange: string) {
  const parsePercent = (text: string) => {
    const normalized = text.replace(",", ".");
    if (!/^-?\d{1,3}(\.\d{1,2})?$/.test(normalized)) return null;
    const value = new Decimal(normalized);
    return value.gte(-100) && value.lte(100) ? value : null;
  };
  const price = parsePercent(priceChange);
  const cost = parsePercent(costChange);
  const baseRevenue = new Decimal(netSales);
  const baseline = new Decimal(grossProfit);
  const baseCost = baseRevenue.minus(baseline);
  if (price === null || cost === null || !baseRevenue.gt(0) || baseCost.lt(0)) return null;
  const revenue = baseRevenue.mul(price.div(100).plus(1));
  const profit = revenue.minus(baseCost.mul(cost.div(100).plus(1)));
  return { revenue, profit, change: profit.minus(baseline), margin: revenue.gt(0) ? profit.div(revenue).mul(100) : null };
}
