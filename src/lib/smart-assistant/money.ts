import Decimal from "decimal.js";

export const MAX_MONEY = new Decimal("9999999999.99");

export function formatTL(amount: { toFixed: (digits: number) => string } | null) {
  if (amount === null) return "Bilinmiyor";
  const fixed = amount.toFixed(2);
  if (!/^-?\d+\.\d{2}$/.test(fixed)) return "Bilinmiyor";
  const [whole, fraction] = fixed.split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + fraction + " TL";
}

export function parseTurkishMoney(value: unknown): Decimal | null {
  if (typeof value !== "string" || value.length > 64) return null;

  const input = value.trim();
  let normalized: string;

  if (/^[1-9]\d{0,2}(?:\.\d{3}){1,3}(?:,\d{1,2})?$/.test(input)) {
    normalized = input.replaceAll(".", "").replace(",", ".");
  } else if (/^\d{1,10}(?:[.,]\d{1,2})?$/.test(input)) {
    normalized = input.replace(",", ".");
  } else {
    return null;
  }

  const amount = new Decimal(normalized);
  return amount.isFinite() && amount.gte(0) && amount.lte(MAX_MONEY)
    ? amount : null;
}

export function formatMoneyInput(value: unknown): string | null {
  return parseTurkishMoney(value)?.toFixed(2) ?? null;
}

export function parseNonNegativeQuantity(value: unknown): Decimal | null {
  if (typeof value !== "string" || value.length > 32) return null;

  const input = value.trim().replace(",", ".");
  if (!/^\d{1,8}(?:\.\d{1,3})?$/.test(input)) return null;

  const quantity = new Decimal(input);
  return quantity.isFinite() && quantity.gte(0) ? quantity : null;
}

export function parsePositiveQuantity(value: unknown): Decimal | null {
  const quantity = parseNonNegativeQuantity(value);
  return quantity !== null && quantity.gt(0) ? quantity : null;
}
