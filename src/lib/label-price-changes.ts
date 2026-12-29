/** Historical audit entries can also describe purchase-only or VAT-only changes.
 * Return only entries with well-formed before/after sale prices that differ. */
export function changedSalePriceProductIds(events: { action: string; details: string | null }[], batchId?: string): string[] {
  const productIds = new Set<string>();
  for (const event of events) {
    if (!event.action.startsWith("PRODUCT_PRICE:") || !event.details) continue;
    try {
      const details: unknown = JSON.parse(event.details);
      if (!details || typeof details !== "object" || !("previousSale" in details) || !("nextSale" in details)) continue;
      if (batchId && (!("batchId" in details) || details.batchId !== batchId)) continue;
      const previous = details.previousSale;
      const next = details.nextSale;
      const valid = (value: unknown) => typeof value === "string" && /^\d{1,10}(?:\.\d{1,2})?$/.test(value);
      if (valid(previous) && valid(next) && Number(previous) !== Number(next)) {
        const id = event.action.slice("PRODUCT_PRICE:".length);
        if (id && id.length <= 200) productIds.add(id);
      }
    } catch { /* malformed historical audit payloads do not count as price changes */ }
  }
  return [...productIds];
}

export function recentPriceCutoff(hours: number, now = Date.now()): Date {
  return new Date(now - hours * 60 * 60 * 1000);
}
