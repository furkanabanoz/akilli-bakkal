import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { buildProductCreditJournalDraft } from "@/lib/product-credit/journal-draft";
const item = (o: string,c: string,v="20") => ({ originalAmount: new Prisma.Decimal(o), collectedAmount: new Prisma.Decimal(c), originalVatRate: new Prisma.Decimal(v) });
describe("product credit journal draft", () => {
  it.each([["300","420"],["300","180"],["300","300"],["0","120"]])("balances original %s and collected %s", (o,c) => {
    const draft = buildProductCreditJournalDraft([item(o,c)],"CASH");
    const sum = (side: "debit"|"credit") => draft.lines.reduce((s,l)=>s.plus(l[side] ?? 0),new Prisma.Decimal(0));
    expect(sum("debit").eq(sum("credit"))).toBe(true);
    expect(draft.provisional).toBe(true);
    expect(draft.requiresDocument).toBe(o!==c);
  });
  it("uses card clearing and separates offsetting adjustments", () => {
    const draft = buildProductCreditJournalDraft([item("100","120"),item("100","80")],"CARD");
    expect(draft.lines.find(l=>l.accountCode==="108")?.debit?.toFixed(2)).toBe("200.00");
    expect(draft.lines.some(l=>l.accountCode==="611" && l.debit?.gt(0))).toBe(true);
    expect(draft.lines.some(l=>l.accountCode==="600" && l.credit?.gt(0))).toBe(true);
    expect(draft.requiresDocument).toBe(true);
  });
  it("rejects empty settlements", () => expect(()=>buildProductCreditJournalDraft([],"CASH")).toThrow());
});
