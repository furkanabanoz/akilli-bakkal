import Decimal from "decimal.js";
import type { SaleDraft } from "./sale-drafts";

/** Canonical cache key for quantities held by other sale drafts.
 * Changing an active draft, notes, or payment fields cannot change this key.
 */
export function draftReservationKey(
  drafts: readonly Pick<SaleDraft, "id" | "items">[],
  activeId: string | undefined,
): string {
  const totals = new Map<string, Decimal>();
  for (const draft of drafts) {
    if (draft.id === activeId) continue;
    for (const item of draft.items) {
      totals.set(item.productId, (totals.get(item.productId) ?? new Decimal(0)).add(item.quantity));
    }
  }
  return JSON.stringify([...totals.entries()]
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([id, quantity]) => [id, quantity.toString()]));
}

/** Decode only a locally generated key, not external input. */
export function draftReservationsFromKey(key: string): Record<string, string> {
  return Object.fromEntries(JSON.parse(key) as [string, string][]);
}
