import Decimal from "decimal.js";
import { packageBaseQuantity } from "./packaging";

export function withinDeliveryLimit(quantity: string, unit: string, remaining: string, factor?: string) {
  try {
    const normalized = quantity.trim().replace(",", ".");
    if (!/^\d{1,9}(\.\d{1,3})?$/.test(normalized)) return false;
    const base = factor === undefined
      ? new Decimal(normalized)
      : packageBaseQuantity(normalized, factor, unit);
    return base.gt(0) && base.lte(remaining) && (unit !== "PIECE" || base.isInteger());
  } catch {
    return false;
  }
}
