const DAY = 86_400_000;
const ISTANBUL_OFFSET = 3 * 3_600_000;

export const PURCHASE_REVIEW_MAX_DAYS = 90;
export const PURCHASE_REVIEW_LIMIT = 50;

function calendarDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null;
}

// Purchase.invoiceDate is a calendar date stored at UTC midnight, not a
// transaction timestamp. Do not shift invoice-date boundaries to Istanbul time.
export function validPurchaseReviewRange(from: string, to: string) {
  const first = calendarDay(from), last = calendarDay(to);
  return first !== null && last !== null && last >= first && last - first < PURCHASE_REVIEW_MAX_DAYS * DAY;
}

type DateParam = string | string[] | undefined;
export function purchaseReviewFilters(from: DateParam, to: DateParam, now = new Date()) {
  // Istanbul is used only for the default current calendar day.
  const today = new Date(now.getTime() + ISTANBUL_OFFSET).toISOString().slice(0, 10);
  const defaultFrom = new Date(Date.parse(today + "T00:00:00Z") - 29 * DAY).toISOString().slice(0, 10);
  const param = (raw: DateParam, fallback: string) => raw === undefined
    ? fallback : typeof raw === "string" && raw.length === 10 ? raw : "";
  const first = param(from, defaultFrom), last = param(to, today);
  return { from: first, to: last, valid: validPurchaseReviewRange(first, last) };
}

export function purchaseReviewHistoryHref(supplierId: string, invoiceDate: string) {
  // Deliberately link to exact supplier/calendar-day history, not an ILIKE
  // text search (invoice numbers may contain literal % or _ characters).
  return "/purchases?" + new URLSearchParams({ historySupplier: supplierId, from: invoiceDate, to: invoiceDate }) + "#purchase-history";
}
