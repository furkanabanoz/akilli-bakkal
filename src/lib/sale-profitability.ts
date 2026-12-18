import Decimal from "decimal.js";

type Line = {
  productId: string;
  lineTotal: string;
  vatRate: string;
  costAmount: string | null;
};

export function saleProfitabilityWarnings(lines: Line[]) {
  return lines.flatMap(line => {
    if (line.costAmount === null) return [{ productId: line.productId, reason: "UNKNOWN_COST" }];
    const gross = new Decimal(line.lineTotal);
    const rate = new Decimal(line.vatRate);
    const net = gross.div(rate.div(100).plus(1));
    const profit = net.minus(line.costAmount);
    if (profit.lt(0)) return [{ productId: line.productId, reason: "BELOW_COST" }];
    if (net.gt(0) && profit.mul(100).lt(net.mul(10))) return [{ productId: line.productId, reason: "LOW_MARGIN" }];
    return [];
  });
}
