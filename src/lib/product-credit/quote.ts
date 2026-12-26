import Decimal from "decimal.js";

export type ProductCreditLine = {
  id: string;
  remainingQuantity: string;
  currentUnitPrice: string;
  unit: string;
};

const MAX = new Decimal("9999999999.99");

function positive(value: string, scale: number) {
  if (!/^\d{1,12}(?:\.\d{1,3})?$/.test(value)) throw new Error("PRODUCT_CREDIT_INVALID_NUMBER");
  const number = new Decimal(value);
  if (!number.gt(0) || number.decimalPlaces() > scale || number.gt(MAX)) throw new Error("PRODUCT_CREDIT_INVALID_NUMBER");
  return number;
}

/** Pure quote calculation. The caller must load authorized open quantities and
 * current prices from the database, never from client-provided prices.
 * This does not post a payment or change historical accounting. */
export function quoteProductCredit(lines: readonly ProductCreditLine[]) {
  if (!lines.length || lines.length > 10000) throw new Error("PRODUCT_CREDIT_INVALID_LINES");
  const ids = new Set<string>();
  let total = new Decimal(0);
  const items = lines.map(line => {
    if (!line.id || ids.has(line.id)) throw new Error("PRODUCT_CREDIT_DUPLICATE_LINE");
    ids.add(line.id);
    const quantity = positive(line.remainingQuantity, line.unit === "PIECE" ? 0 : 3);
    const price = positive(line.currentUnitPrice, 2);
    const amount = quantity.mul(price).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (!amount.gt(0) || amount.gt(MAX)) throw new Error("PRODUCT_CREDIT_INVALID_TOTAL");
    total = total.plus(amount);
    if (total.gt(MAX)) throw new Error("PRODUCT_CREDIT_INVALID_TOTAL");
    return { id: line.id, quantity: quantity.toString(), unitPrice: price.toFixed(2), amount: amount.toFixed(2) };
  });
  return { items, total: total.toFixed(2) };
}
