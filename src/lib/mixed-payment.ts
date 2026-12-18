import Decimal from "decimal.js";

export type MixedSplitMode = "CASH" | "CARD" | "CREDIT";

export function normalizeMixedInput(value: string, maximum: string): string | null {
  if (!/^(?:\d+(?:[.,]\d{0,2})?|[.,]\d{0,2})?$/.test(value)) return null;
  if (!value) return "";
  const normalized = value.replace(",", ".");
  const amount = new Decimal(normalized === "." ? "0" : normalized);
  const limit = Decimal.max(0, maximum);
  return amount.gt(limit) ? limit.toFixed(2) : value;
}

export function distributeMixedPayment(total: string, cashInput: string, cardInput: string,
  creditInput: string, mode: MixedSplitMode) {
  const limit = Decimal.max(0, total).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  function bounded(value: string, maximum: Decimal) {
    const parsed = normalizeMixedInput(value, maximum.toFixed(2));
    return new Decimal(!parsed || parsed === "." || parsed === "," ? "0" : parsed.replace(",", "."));
  }
  const cash = bounded(cashInput, limit);
  const remaining = limit.sub(cash);
  const card = mode === "CARD" ? bounded(cardInput, remaining)
    : mode === "CREDIT" ? remaining.sub(bounded(creditInput, remaining)) : remaining;
  const credit = remaining.sub(card);
  const amounts = { cash: cash.toFixed(2), card: card.toFixed(2), credit: credit.toFixed(2) };
  // Keep the manual field's partial input/caret intact; calculated fields use cents.
  function display(raw: string, computed: string) {
    const normalized = normalizeMixedInput(raw, computed);
    if (normalized !== raw) return computed;
    const value = raw.replace(",", ".");
    return new Decimal(!value || value === "." ? "0" : value).eq(computed) ? raw : computed;
  }
  return { ...amounts, display: {
    cash: display(cashInput, amounts.cash),
    card: mode === "CARD" ? display(cardInput, amounts.card) : amounts.card,
    credit: mode === "CREDIT" ? display(creditInput, amounts.credit) : amounts.credit,
  } };
}
