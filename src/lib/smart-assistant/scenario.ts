import Decimal from "decimal.js";

export function simulateMargin(netSales: string, grossProfit: string, priceChange: string, costChange: string, volumeChange = "0") {
  const parsePercent = (text: string) => {
    const normalized = text.replace(",", ".");
    if (!/^-?\d{1,3}(\.\d{1,2})?$/.test(normalized)) return null;
    const value = new Decimal(normalized);
    return value.gte(-100) && value.lte(100) ? value : null;
  };
  const price = parsePercent(priceChange);
  const cost = parsePercent(costChange);
  const volume = parsePercent(volumeChange);
  const baseRevenue = new Decimal(netSales);
  const baseline = new Decimal(grossProfit);
  const baseCost = baseRevenue.minus(baseline);
  if (price === null || cost === null || volume === null || !baseRevenue.gt(0) || baseCost.lt(0)) return null;
  const volumeRatio = volume.div(100).plus(1);
  const repriced = baseRevenue.mul(price.div(100).plus(1));
  const repricedContribution = repriced.minus(baseCost.mul(cost.div(100).plus(1)));
  const revenue = repriced.mul(volumeRatio);
  const profit = repricedContribution.mul(volumeRatio);
  const change = profit.minus(baseline);
  return {
    revenue, profit, change, margin: revenue.gt(0) ? profit.div(revenue).mul(100) : null,
    changePercent: baseline.gt(0) ? change.div(baseline).mul(100) : null,
    targetVolumePercent: baseline.gt(0) && repricedContribution.gt(0) ? baseline.div(repricedContribution).mul(100) : null,
  };
}
