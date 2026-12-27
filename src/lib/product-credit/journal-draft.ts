import { Prisma } from "@/generated/prisma/client";
import { summarizeProductCreditAdjustments } from "./adjustment-totals";

/** Provisional accounting draft only. Account classification and tax document
 * policy must be approved before this is used for actual posting. */
export function buildProductCreditJournalDraft(items: readonly { originalAmount: Prisma.Decimal; collectedAmount: Prisma.Decimal; originalVatRate: Prisma.Decimal }[], method: "CASH" | "CARD") {
  if (!items.length || !["CASH","CARD"].includes(method)) throw new Error("PRODUCT_CREDIT_INVALID_JOURNAL");
  const totals = summarizeProductCreditAdjustments(items);
  const original = items.reduce((s,i)=>s.plus(i.originalAmount),new Prisma.Decimal(0));
  const collected = items.reduce((s,i)=>s.plus(i.collectedAmount),new Prisma.Decimal(0));
  const lines: { accountCode: string; debit?: Prisma.Decimal; credit?: Prisma.Decimal }[] = [];
  const add = (accountCode: string, side: "debit" | "credit", amount: Prisma.Decimal) => {
    if (amount.gt(0)) lines.push({ accountCode, [side]: amount });
  };
  add(method === "CASH" ? "100" : "108", "debit", collected);
  add("120", "credit", original);
  add("600", "credit", totals.increase.net);
  add("391", "credit", totals.increase.vat);
  add("611", "debit", totals.decrease.net);
  add("391", "debit", totals.decrease.vat);
  const sum = (side: "debit" | "credit") => lines.reduce((s,l)=>s.plus(l[side] ?? 0),new Prisma.Decimal(0));
  if (!sum("debit").eq(sum("credit"))) throw new Error("PRODUCT_CREDIT_UNBALANCED_JOURNAL");
  return { lines, requiresDocument: totals.requiresDocument, provisional: true as const };
}
