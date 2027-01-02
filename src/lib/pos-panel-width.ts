export const DEFAULT_POS_CART_WIDTH = 60;
export const MIN_POS_CART_WIDTH = 35;
export const MAX_POS_CART_WIDTH = 78;

export function clampPosCartWidth(value: number): number {
  return Number.isFinite(value)
    ? Math.max(MIN_POS_CART_WIDTH, Math.min(MAX_POS_CART_WIDTH, Math.round(value)))
    : DEFAULT_POS_CART_WIDTH;
}

export function parsePosCartWidth(value: string | null): number {
  return value === null || !value.trim() ? DEFAULT_POS_CART_WIDTH : clampPosCartWidth(Number(value));
}

/** Convert a pointer coordinate to the share of the two adjustable panels. */
export function posCartWidthFromPointer(clientX: number, left: number, available: number, dividerOffset: number): number {
  if (!Number.isFinite(available) || available <= 0) return DEFAULT_POS_CART_WIDTH;
  return clampPosCartWidth((clientX - left - dividerOffset) / available * 100);
}
