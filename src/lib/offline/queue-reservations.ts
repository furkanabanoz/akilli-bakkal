import Decimal from "decimal.js";
import type { OfflineSalePayload } from "./sale-types";
import type { OfflineOperation } from "./types";

/** Only quantity changes invalidate the POS catalog. The caller supplies scoped operations. */
export function queueReservationKey(
  operations: readonly OfflineOperation[],
  isOffline: boolean,
): string {
  const totals = new Map<string, Decimal>();
  for (const operation of operations) {
    if (operation.type !== "SALE" || (operation.status === "SYNCED" &&
      (!isOffline || operation.catalogReconciledAt))) continue;
    const payload = operation.payload as OfflineSalePayload;
    if (!Array.isArray(payload?.items)) continue;
    for (const item of payload.items) {
      totals.set(item.productId, (totals.get(item.productId) ?? new Decimal(0)).plus(item.quantity));
    }
  }
  return JSON.stringify([...totals.entries()]
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([id, quantity]) => [id, quantity.toString()]));
}

/** Decode only a locally generated key. */
export function queueReservationsFromKey(key: string): Map<string, Decimal> {
  return new Map((JSON.parse(key) as [string, string][]).map(([id, quantity]) => [id, new Decimal(quantity)]));
}
