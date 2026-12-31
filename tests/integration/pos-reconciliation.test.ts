import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import "./safety";
import { renderToStaticMarkup } from "react-dom/server";

const authState = vi.hoisted(() => ({ session: undefined as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => authState.session) }));
vi.mock("next/navigation", () => ({ redirect: (url: string): never => { throw new Error("NEXT_REDIRECT:" + url); } }));

import { prisma } from "@/lib/prisma";
import { loadPosJournalDays } from "@/lib/accounting/pos-reconciliation";
import { statementRange } from "@/lib/statement-export";
import PosReconciliationPage from "@/app/(workspace)/accounting/pos-reconciliation/page";
import type { JournalSourceType } from "@/generated/prisma/client";

async function fixture() {
  const store = await prisma.store.create({ data: {
    name: randomUUID(), accountingStatus: "ACTIVE", accountingActivatedAt: new Date("2024-12-01T00:00:00Z"),
  } });
  const user = await prisma.user.create({ data: {
    storeId: store.id, name: "Test", email: randomUUID() + "@pos-preview.invalid",
    passwordHash: "test-only", role: "OWNER", emailVerified: true,
  } });
  const account = await prisma.chartOfAccount.create({ data: { storeId: store.id, code: "108", name: "POS", type: "ASSET" } });
  const cash = await prisma.chartOfAccount.create({ data: { storeId: store.id, code: "100", name: "Kasa", type: "ASSET" } });
  let number = 0;
  async function entry(sourceType: JournalSourceType, date: string, debit: string, credit: string, status: "POSTED" | "DRAFT" = "POSTED", accountId = account.id) {
    return prisma.journalEntry.create({ data: {
      storeId: store.id, entryNumber: ++number, entryDate: new Date(date), description: "Synthetic",
      sourceType, status, postedAt: status === "POSTED" ? new Date(date) : null,
      lines: { create: [
        { accountId, debit, credit },
        { accountId: cash.id, debit: credit, credit: debit },
      ] },
    } });
  }
  return { store, user, entry, cash, account };
}

describe("POS reconciliation: real PostgreSQL", () => {
  afterAll(() => prisma.$disconnect());
  it("isolates tenants, dates, account, posting state and non-card sources", async () => {
    const own = await fixture(), foreign = await fixture();
    await own.entry("SALE", "2024-12-28T20:59:59Z", "900", "0"); // Before 29 December in Turkey.
    await own.entry("SALE", "2024-12-28T21:00:00Z", "105.25", "0");
    await own.entry("CUSTOMER_PAYMENT", "2024-12-29T10:00:00Z", "20.10", "0");
    await own.entry("SALE_RETURN", "2024-12-29T20:59:59Z", "0", "5.35");
    await own.entry("OPENING_BALANCE", "2024-12-29T12:00:00Z", "1000", "0");
    await own.entry("MANUAL", "2024-12-29T14:00:00Z", "0", "50");
    await own.entry("SALE", "2024-12-29T21:00:00Z", "200", "0");
    await own.entry("SALE", "2024-12-29T13:00:00Z", "400", "0", "DRAFT");
    await own.entry("SALE", "2024-12-29T13:00:00Z", "300", "0", "POSTED", own.cash.id);
    await foreign.entry("SALE", "2024-12-29T13:00:00Z", "777", "0");
    // A malformed historical journal referencing a foreign account is not visible.
    await own.entry("SALE", "2024-12-29T13:00:00Z", "888", "0", "POSTED", foreign.account.id);
    const range = statementRange(new URLSearchParams({ from: "2024-12-29", to: "2024-12-29" }))!;
    const [row] = await loadPosJournalDays(own.store.id, range);
    expect(row.day).toBe("2024-12-29");
    expect(row.receipts.toFixed(2)).toBe("125.35");
    expect(row.refunds.toFixed(2)).toBe("5.35");
    expect(row.otherDebit.toFixed(2)).toBe("1000.00");
    expect(row.otherCredit.toFixed(2)).toBe("50.00");
    expect(row.activity).toBe(3);
    expect((await loadPosJournalDays(own.store.id, range)).length).toBe(1);

    authState.session = { user: { id: own.user.id, storeId: own.store.id, authVersion: own.user.authVersion } };
    const params = { searchParams: Promise.resolve({ from: "2024-12-29", to: "2024-12-29" }) };
    const markup = renderToStaticMarkup(await PosReconciliationPage(params));
    expect(markup).toContain("120,00 TL");
    expect(markup).toContain("950,00 TL");
    expect(markup).not.toContain("777,00 TL");
    expect(markup).toContain("Harici raporla karşılaştır");
    expect(markup).not.toContain("888,00 TL");
    const invalid = renderToStaticMarkup(await PosReconciliationPage({
      searchParams: Promise.resolve({ from: "2024-02-30", to: "2024-12-29" }),
    }));
    expect(invalid).toContain("geçerli bir tarih aralığı");
    expect(invalid).not.toContain("Harici raporla karşılaştır");
    await prisma.store.update({ where: { id: own.store.id }, data: { accountingActivatedAt: new Date("2024-12-29T09:00:00Z") } });
    const incomplete = renderToStaticMarkup(await PosReconciliationPage(params));
    expect(incomplete).toContain("karşılaştırma bu dönem için kapalıdır");
    expect(incomplete).not.toContain("Harici raporla karşılaştır");
    const cashier = await prisma.user.create({ data: {
      storeId: own.store.id, name: "Cashier", email: randomUUID() + "@pos-preview.invalid",
      passwordHash: "test-only", role: "CASHIER", emailVerified: true,
    } });
    authState.session = { user: { id: cashier.id, storeId: own.store.id, authVersion: cashier.authVersion } };
    await expect(PosReconciliationPage(params)).rejects.toThrow("NEXT_REDIRECT:/");
  });
});
