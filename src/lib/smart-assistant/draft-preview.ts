import Decimal from "decimal.js";

type PreviewLine = { productId: string; quantity: string };

export function readDraftPreview(value: unknown): PreviewLine[] {
  if (typeof value !== "string" || value.length > 1500) return [];
  try {
    const raw: unknown = JSON.parse(value);
    if (!Array.isArray(raw) || !raw.length || raw.length > 8) return [];
    const lines: PreviewLine[] = [];
    for (const row of raw) {
      if (!row || typeof row.productId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(row.productId)
          || typeof row.quantity !== "string" || !/^\d{1,8}(\.\d{1,3})?$/.test(row.quantity)
          || !new Decimal(row.quantity).gt(0)) return [];
      lines.push({ productId: row.productId, quantity: row.quantity });
    }
    return new Set(lines.map(row => row.productId)).size === lines.length ? lines : [];
  } catch {
    return [];
  }
}
