import Decimal from "decimal.js";

const D = Decimal.clone({ precision: 40 });

// Allocate from invoice snapshots, not the current price or rounded package unit cost.
export function purchaseReturnAmounts(line: {
  unit: string; quantity: string; netAmount: string | null;
  vatAmount: string | null; lineTotal: string;
}, returned: string, requested: string) {
  if (line.netAmount === null || line.vatAmount === null) throw new Error("RETURN_TAX_UNKNOWN");
  const amounts = [line.netAmount, line.vatAmount, line.lineTotal];
  if (amounts.some(raw => !/^\d{1,10}(\.\d{1,2})?$/.test(raw))) throw new Error("RETURN_INVALID_TOTAL");
  const [net, vat, total] = amounts.map(raw => new D(raw));
  if (!net.plus(vat).eq(total)) throw new Error("RETURN_INVALID_TOTAL");
  const quantities = [line.quantity, returned, requested.trim().replace(",", ".")];
  if (quantities.some(raw => !/^\d{1,9}(\.\d{1,3})?$/.test(raw))) throw new Error("RETURN_INVALID_QUANTITY");
  const [original, before, quantity] = quantities.map(raw => new D(raw));
  const after = before.plus(quantity);
  if (!quantity.gt(0) || after.gt(original) ||
      (line.unit === "PIECE" && [original, before, quantity].some(q => !q.isInteger()))) {
    throw new Error("RETURN_INVALID_QUANTITY");
  }
  const allocate = (amount: Decimal) => {
    const cumulative = (q: Decimal) => amount.mul(q).div(original).toDecimalPlaces(2, D.ROUND_HALF_UP);
    return cumulative(after).minus(cumulative(before));
  };
  const netCredit = allocate(net), vatCredit = allocate(vat);
  return { net: netCredit.toFixed(2), vat: vatCredit.toFixed(2),
    total: netCredit.plus(vatCredit).toFixed(2), remaining: original.minus(after).toString() };
}
