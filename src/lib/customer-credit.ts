import Decimal from "decimal.js";

export function creditDecision(
  balance: Decimal.Value, amount: Decimal.Value, limit: Decimal.Value | null,
  policy: string, managerApproved: boolean,
) {
  if (limit === null || new Decimal(balance).plus(amount).lte(limit)) return "ALLOW";
  if (policy === "WARN") return "WARN";
  if (policy === "APPROVAL") return managerApproved ? "APPROVED" : "APPROVAL_REQUIRED";
  return "BLOCK";
}

export function businessDay(now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const read = (type: string) => parts.find(part => part.type === type)?.value;
  return new Date(`${read("year")}-${read("month")}-${read("day")}T00:00:00Z`);
}

export function creditDueOn(soldAt: Date, termDays: number | null) {
  if (termDays === null) return null;
  const date = businessDay(soldAt);
  date.setUTCDate(date.getUTCDate() + termDays);
  return date;
}

type Movement = { amount: Decimal.Value; type: string; saleId: string | null; dueOn: Date | null; productCreditReversalOfId?: string | null };

// Linked returns reduce their original invoice first. Unallocated credits reduce oldest outstanding debt.
// The report is derived and never rewrites the ledger or creates due dates for legacy balances.
export function allocateCustomerDebt(entries: Movement[], balance: Decimal.Value) {
  const accounts = entries.filter(row => row.type === "CREDIT_SALE").map(row => ({ ...row, remaining: new Decimal(row.amount) }));
  const bySale = new Map(accounts.filter(row => row.saleId).map(row => [row.saleId, row]));
  const documentOffsets = new Map<string, Decimal>();
  for (const entry of entries) {
    if (entry.type === "OFFSET" && entry.saleId) {
      documentOffsets.set(entry.saleId, (documentOffsets.get(entry.saleId) ?? new Decimal(0)).plus(entry.amount));
    }
  }
  for (const [saleId, value] of documentOffsets) {
    const account = bySale.get(saleId);
    if (account) account.remaining = Decimal.max(0, account.remaining.plus(value));
  }
  let credits = new Decimal(0);
  for (const entry of entries) {
    if (entry.type === "OPENING" || (entry.type === "OFFSET" && entry.saleId)) continue;
    let credit = new Decimal(entry.amount).negated();
    if (entry.type === "PAYMENT" && entry.productCreditReversalOfId && !entry.saleId && credit.lt(0)) {
      // Original product settlement is an unallocated credit. Its append-only reversal cancels that credit.
      credits = credits.plus(credit);
      continue;
    }
    if (credit.lte(0)) continue;
    const source = entry.type === "SALE_RETURN" || entry.type === "PAYMENT" ? bySale.get(entry.saleId) : undefined;
    if (source) {
      const applied = Decimal.min(credit, source.remaining);
      source.remaining = source.remaining.minus(applied);
      credit = credit.minus(applied);
    }
    credits = credits.plus(credit);
  }
  credits = Decimal.max(0, credits);
  const ledger = entries.reduce((sum, row) => sum.plus(row.amount), new Decimal(0));
  const difference = new Decimal(balance).minus(ledger);
  const opening = entries.filter(row => row.type === "OPENING")
    .reduce((sum, row) => sum.plus(row.amount), new Decimal(0));
  const reviewed = entries.filter(row => row.type === "OFFSET" && !row.saleId)
    .reduce((sum, row) => sum.plus(row.amount), new Decimal(0));
  const unallocated = difference.plus(opening).plus(reviewed);
  const undatedOpening = Decimal.max(0, unallocated);
  credits = credits.plus(Decimal.max(0, unallocated.negated()));
  const openingApplied = Decimal.min(credits, undatedOpening);
  credits = credits.minus(openingApplied);
  const invoices = accounts.map(account => {
    const applied = Decimal.min(credits, account.remaining);
    credits = credits.minus(applied);
    return { dueOn: account.dueOn, remaining: account.remaining.minus(applied) };
  });
  return { invoices, undatedOpening: undatedOpening.minus(openingApplied) };
}

export function ageCustomerDebt(entries: Movement[], balance: Decimal.Value, now: Date) {
  const { invoices, undatedOpening } = allocateCustomerDebt(entries, balance);
  const totals = Array.from({ length: 6 }, () => new Decimal(0));
  totals[5] = undatedOpening;
  const today = businessDay(now).getTime();
  for (const account of invoices) {
    const days = account.dueOn ? (today - account.dueOn.getTime()) / 86400000 : null;
    const index = days === null ? 5 : days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;
    totals[index] = totals[index].plus(account.remaining);
  }
  return totals;
}
