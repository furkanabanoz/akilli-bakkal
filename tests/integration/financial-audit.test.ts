import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import "./safety";
import { renderToStaticMarkup } from "react-dom/server";

const authState = vi.hoisted(() => ({ session: undefined as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => authState.session) }));
vi.mock("next/navigation", () => ({ redirect: (url: string): never => { throw new Error("NEXT_REDIRECT:" + url); } }));

import AccountingPage from "@/app/(workspace)/accounting/page";
import { prisma } from "@/lib/prisma";
import { AUDIT_PREVIEW_LIMIT, loadFinancialAudit } from "@/lib/accounting/financial-audit";

async function fixture(name: string) {
  const store = await prisma.store.create({ data: { name: name + randomUUID() } });
  async function user(role: "OWNER" | "MANAGER" | "CASHIER") {
    return prisma.user.create({ data: {
      storeId: store.id, name: role, role, email: randomUUID() + "@audit.invalid", passwordHash: "test-only",
    } });
  }
  const owner = await user("OWNER"), manager = await user("MANAGER"), cashier = await user("CASHIER");
  async function customer(name: string, balance: string, amount?: string, active = true) {
    const card = await prisma.customer.create({ data: { storeId: store.id, name, balance, active } });
    if (amount !== undefined) await prisma.customerLedgerEntry.create({ data: {
      storeId: store.id, customerId: card.id, type: "OPENING", amount, balanceAfter: amount,
    } });
    return card;
  }
  async function supplier(name: string, balance: string, amount?: string) {
    const card = await prisma.supplier.create({ data: { storeId: store.id, name, balance } });
    if (amount !== undefined) await prisma.supplierLedgerEntry.create({ data: {
      storeId: store.id, supplierId: card.id, type: "OPENING", amount, balanceAfter: amount,
    } });
    return card;
  }
  async function cash(expected: string | null, counted: string | null, difference: string | null) {
    const session = await prisma.cashSession.create({ data: {
      storeId: store.id, openedByUserId: owner.id, closedByUserId: owner.id,
      openingAmount: "100", expectedAmount: expected, countedAmount: counted, difference,
      closedAt: new Date("2026-12-10T12:00:00Z"),
    } });
    await prisma.cashMovement.createMany({ data: [
      { storeId: store.id, cashSessionId: session.id, type: "MANUAL_IN", amount: "10", method: "CASH", userId: owner.id },
      { storeId: store.id, cashSessionId: session.id, type: "MANUAL_OUT", amount: "-5", method: "CASH", userId: owner.id },
      { storeId: store.id, cashSessionId: session.id, type: "SALE", amount: "100", method: "CARD", userId: owner.id },
    ] });
    return session;
  }
  const account = await prisma.chartOfAccount.create({ data: {
    storeId: store.id, name: "Denetim hesap", code: "100", type: "ASSET",
  } });
  async function journal(entryNumber: number, status: "POSTED" | "DRAFT", debit: string, credit: string, creditAccountId = account.id) {
    return prisma.journalEntry.create({ data: {
      storeId: store.id, entryNumber, status, description: "Synthetic audit fixture",
      lines: { create: [
        { accountId: account.id, debit, credit: "0" },
        { accountId: creditAccountId, debit: "0", credit },
      ] },
    } });
  }
  return { store, owner, manager, cashier, customer, supplier, cash, account, journal };
}
const signIn = (u: Awaited<ReturnType<typeof fixture>>["owner"]) => {
  authState.session = { user: { id: u.id, storeId: u.storeId, authVersion: u.authVersion } };
};

describe("financial integrity audit (real PostgreSQL)", () => {
  afterAll(() => prisma.$disconnect());

  it("detects offsetting balances, cash arithmetic and per-entry journal faults without leaking or changing records", async () => {
    const own = await fixture("Own audit"), foreign = await fixture("Foreign audit");
    const over = await own.customer("Overstated customer", "120", "100");
    const under = await own.customer("Archived understated customer", "80", "100", false);
    const paid = await own.customer("Correct customer", "75", "100");
    await prisma.customerLedgerEntry.create({ data: {
      storeId: own.store.id, customerId: paid.id, amount: "-25", balanceAfter: "75", type: "PAYMENT",
    } });
    await own.customer("Zero customer", "0");
    const supplier = await own.supplier("Supplier missing movements", "14");
    await own.supplier("Correct negative supplier", "-3", "-3");
    const foreignCustomer = await foreign.customer("Foreign private customer NAME", "67", "1");
    const foreignSupplier = await foreign.supplier("Foreign private supplier NAME", "99", "1");

    const validCash = await own.cash("105", "107", "2");
    const invalidCash = await own.cash("104", "107", "3");
    const incompleteCash = await own.cash(null, null, null);
    const foreignCash = await foreign.cash("106", "108", "2");
    await prisma.cashSession.create({ data: {
      storeId: own.store.id, openedByUserId: own.owner.id, openingAmount: "99",
    } });

    await own.journal(1, "POSTED", "100", "80");
    await own.journal(2, "POSTED", "80", "100");
    await own.journal(3, "POSTED", "10", "10");
    await own.journal(4, "DRAFT", "100", "1");
    await own.journal(5, "POSTED", "12", "12", foreign.account.id);
    await foreign.journal(99, "POSTED", "50", "1");
    // Legacy malformed references owned by this store; only the counts may be exposed.
    await prisma.customerLedgerEntry.create({ data: {
      storeId: own.store.id, customerId: foreignCustomer.id, amount: "20", balanceAfter: "20", type: "OPENING",
    } });
    await prisma.supplierLedgerEntry.create({ data: {
      storeId: own.store.id, supplierId: foreignSupplier.id, amount: "30", balanceAfter: "30", type: "OPENING",
    } });
    await prisma.cashMovement.create({ data: {
      storeId: own.store.id, cashSessionId: foreignCash.id, type: "MANUAL_IN", amount: "40", method: "CASH",
    } });
    // Other store's corrupt input must not affect our own card/cash totals.
    await prisma.customerLedgerEntry.create({ data: {
      storeId: foreign.store.id, customerId: paid.id, amount: "123", balanceAfter: "123", type: "OPENING",
    } });
    await prisma.cashMovement.create({ data: {
      storeId: foreign.store.id, cashSessionId: validCash.id, type: "MANUAL_IN", amount: "123", method: "CASH",
    } });

    const counts = async () => Promise.all([
      prisma.customerLedgerEntry.count(), prisma.supplierLedgerEntry.count(),
      prisma.cashMovement.count(), prisma.journalEntry.count(), prisma.auditEvent.count(),
    ]);
    const before = await counts();
    const result = await loadFinancialAudit(own.store.id);
    expect(result.customers.total).toBe(2);
    expect(new Map(result.customers.rows.map(row => [row.id, row.difference.toFixed(2)])))
      .toEqual(new Map([[over.id, "20.00"], [under.id, "-20.00"]]));
    expect(result.suppliers.rows.map(row => [row.id, row.difference.toFixed(2)]))
      .toEqual([[supplier.id, "14.00"]]);
    expect(result.cash.total).toBe(2);
    expect(result.cash.rows.map(row => row.id).sort()).toEqual([invalidCash.id, incompleteCash.id].sort());
    expect(result.cash.rows.find(row => row.id === invalidCash.id)?.calculated.toFixed(2)).toBe("105.00");
    expect(result.journals.total).toBe(3);
    expect(result.journals.rows.map(row => [row.entryNumber, row.difference.toFixed(2), row.invalidAccount]))
      .toEqual([[5, "0.00", true], [2, "-20.00", false], [1, "20.00", false]]);
    expect(result.scope).toEqual({ customerEntries: 1, supplierEntries: 1, cashMovements: 1 });
    expect(result.sources.available).toBe(false);

    const render = async () => renderToStaticMarkup(await AccountingPage({ searchParams: Promise.resolve({ audit: "1" }) }));
    signIn(own.owner);
    const markup = await render();
    expect(markup).toContain("Finansal denetim merkezi");
    expect(markup).toContain("Arşivlenmiş");
    expect(markup).toContain("Muhasebe etkin değil");
    expect(markup).toContain("Overstated customer");
    expect(markup).not.toContain("Foreign private");
    expect(markup).not.toContain(foreignCustomer.id);
    expect(markup).not.toContain(foreignCash.id);
    signIn(own.manager);
    expect(await render()).toContain("Overstated customer");
    signIn(own.cashier);
    await expect(render()).rejects.toThrow("NEXT_REDIRECT:/");
    authState.session = undefined;
    await expect(render()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(await counts()).toEqual(before);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: over.id } })).balance.toFixed(2)).toBe("120.00");
  });

  it("retains exact totals while limiting detail rows, and has a clean empty result", async () => {
    const own = await fixture("Bounded audit");
    const empty = await loadFinancialAudit(own.store.id);
    expect([empty.customers.total, empty.suppliers.total, empty.cash.total, empty.journals.total]).toEqual([0, 0, 0, 0]);
    await prisma.customer.createMany({ data: Array.from({ length: AUDIT_PREVIEW_LIMIT + 4 }, (_, i) => ({
      storeId: own.store.id, name: "Audit " + i, balance: "1.00",
    })) });
    const result = await loadFinancialAudit(own.store.id);
    expect(result.customers.rows).toHaveLength(AUDIT_PREVIEW_LIMIT);
    expect(result.customers.total).toBe(AUDIT_PREVIEW_LIMIT + 4);
    signIn(own.owner);
    const markup = renderToStaticMarkup(await AccountingPage({ searchParams: Promise.resolve({ audit: "1" }) }));
    expect(markup).toContain("İlk 25 aday gösteriliyor; toplam 29");
  });

  it("shows a current source with a missing journal in the same read-only report, not an inactive clean result", async () => {
    const own = await fixture("Source audit panel");
    await prisma.store.update({ where: { id: own.store.id }, data: {
      accountingStatus: "ACTIVE", accountingActivatedAt: new Date("2026-01-01T00:00:00Z"),
    } });
    const category = await prisma.expenseCategory.create({ data: { storeId: own.store.id, name: "Expense audit" } });
    const expense = await prisma.expense.create({ data: {
      storeId: own.store.id, userId: own.owner.id, categoryId: category.id,
      amount: "12", paymentChannel: "BANK_TRANSFER", createdAt: new Date("2026-01-03T00:00:00Z"),
    } });
    const audit = await loadFinancialAudit(own.store.id);
    expect(audit.sources.available).toBe(true);
    expect(audit.sources.total).toBe(1);
    expect(audit.sources.rows[0]).toMatchObject({ sourceType: "EXPENSE", sourceId: expense.id, postedCount: 0 });
    signIn(own.owner);
    const markup = renderToStaticMarkup(await AccountingPage({ searchParams: Promise.resolve({ audit: "1" }) }));
    expect(markup).toContain("İşlem–yevmiye bağlantıları");
    expect(markup).toContain("Eksik kesinleşmiş fiş");
    expect(markup).toContain(expense.id);
    expect(markup).not.toContain("Bu kontrollerde tutarsızlık bulunmadı");
  });

});
