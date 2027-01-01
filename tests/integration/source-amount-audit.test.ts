import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import "./safety";

vi.mock("server-only", () => ({}));

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ensureDefaultAccountsInTransaction } from "@/lib/accounting/accounts";
import { createJournalEntry } from "@/lib/accounting/journal";
import { postSaleAccounting } from "@/lib/accounting/sales";
import { postReturnAccounting } from "@/lib/accounting/returns";
import { postPurchaseAccounting } from "@/lib/accounting/purchases";
import { getSourceAmountAudit, SOURCE_AMOUNT_LIMIT } from "@/lib/accounting/source-amount-audit";
import { loadFinancialAudit } from "@/lib/accounting/financial-audit";

const activation = new Date("2026-01-02T12:00:00Z");
const before = new Date("2026-01-01T12:00:00Z");
const after = new Date("2026-01-03T12:00:00Z");
const decimal = (v: string) => new Prisma.Decimal(v);

async function fixture(status: "ACTIVE" | "LEGACY" = "ACTIVE") {
  const store = await prisma.store.create({ data: {
    name: "Gross audit " + randomUUID(),
    accountingStatus: status, accountingActivatedAt: status === "ACTIVE" ? activation : null,
  } });
  const storeId = store.id;
  const owner = await prisma.user.create({ data: {
    storeId, email: randomUUID() + "@gross.invalid", role: "OWNER", name: "Gross audit owner", passwordHash: "test-only",
  } });
  const userId = owner.id;
  const product = await prisma.product.create({ data: { storeId, name: "Gross audit product", purchasePrice: "30", salePrice: "120" } });
  const supplier = await prisma.supplier.create({ data: { storeId, name: "Gross audit supplier" } });
  const category = await prisma.expenseCategory.create({ data: { storeId, name: "Gross audit expense" } });
  await prisma.$transaction(tx => ensureDefaultAccountsInTransaction(tx, storeId));

  async function sale(createdAt = after, post = true) {
    const source = await prisma.sale.create({ data: {
      storeId, userId, createdAt, total: "120", subtotal: "120", paymentMethod: "CASH",
      items: { create: { productId: product.id, productName: product.name, quantity: "1", vatRate: "20",
        unitPrice: "120", lineTotal: "120", unitCost: "30", costAmount: "30" } },
      payments: { create: [{ method: "CASH", amount: "50", storeId }, { method: "CARD", amount: "70", storeId }] },
    }, include: { items: true, payments: true } });
    const journal = post ? await prisma.$transaction(tx => postSaleAccounting(tx, {
      storeId, userId, saleId: source.id, entryDate: createdAt, total: source.total,
      items: source.items.map(item => ({ ...item, unitCost: item.unitCost! })),
      payments: source.payments,
    })) : null;
    return { source, journal };
  }

  async function saleReturn(original: Awaited<ReturnType<typeof sale>>, post = true) {
    const source = await prisma.saleReturn.create({ data: {
      storeId, userId, saleId: original.source.id, createdAt: after, type: "RETURN", method: "CARD", total: "60",
      items: { create: { saleItemId: original.source.items[0].id, productName: product.name, quantity: "0.5",
        lineTotal: "60", costAmount: "15" } },
      payments: { create: { storeId, method: "CARD", amount: "60" } },
    }, include: { items: true, payments: true } });
    const journal = post ? await prisma.$transaction(tx => postReturnAccounting(tx, {
      storeId, userId, saleId: original.source.id, returnId: source.id, type: "RETURN", total: source.total,
      originalItems: original.source.items, previousItems: [], items: source.items, payments: source.payments,
    })) : null;
    return { source, journal };
  }

  async function purchase(completeTax = true, post = true) {
    const source = await prisma.purchase.create({ data: {
      storeId, userId, supplierId: supplier.id, createdAt: after, invoiceDate: before,
      total: "120", netAmount: completeTax ? "100" : null, vatAmount: completeTax ? "20" : null,
      items: { create: { productId: product.id, productName: product.name, unit: "PIECE",
        quantity: "1", unitCost: "120", lineTotal: "120",
        netAmount: completeTax ? "100" : null, vatRate: completeTax ? "20" : null,
        vatAmount: completeTax ? "20" : null } },
    } });
    const journal = post ? await prisma.$transaction(tx => postPurchaseAccounting(tx, {
      storeId, userId, purchaseId: source.id,
    })) : null;
    return { source, journal };
  }

  async function expense(options: {
    createdAt?: Date; amount?: string; channel?: "CASH" | "BANK_TRANSFER" | "DEBIT_CARD" | "CREDIT_CARD" | null;
    journalAmount?: string; post?: boolean; key?: string;
  } = {}) {
    const channel = options.channel === undefined ? "BANK_TRANSFER" : options.channel;
    const source = await prisma.expense.create({ data: {
      storeId, userId, categoryId: category.id, createdAt: options.createdAt ?? after,
      amount: options.amount ?? "12", paymentChannel: channel,
    } });
    const journal = options.post !== false ? await expenseJournal(source.id, options.journalAmount ?? source.amount.toFixed(2), channel, options.key) : null;
    return { source, journal };
  }

  async function expenseJournal(sourceId: string, amount: string, channel: string | null = "BANK_TRANSFER", key = "EXPENSE_REQUEST:" + randomUUID()) {
    return prisma.$transaction(tx => createJournalEntry(tx, {
      storeId, userId, sourceType: "EXPENSE", sourceId, idempotencyKey: key,
      description: "Synthetic expense via current posting account mapping",
      lines: [{ accountCode: "770", debit: amount }, {
        accountCode: channel === "CASH" ? "100" : channel === "CREDIT_CARD" ? "300.01" : "102", credit: amount,
      }],
    }));
  }

  async function account(code: string) {
    return prisma.chartOfAccount.findUniqueOrThrow({ where: { storeId_code: { storeId, code } } });
  }

  return { store, account, sale, saleReturn, purchase, expense, expenseJournal };
}

async function load(storeId: string) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return getSourceAmountAudit(tx, storeId);
  }, { isolationLevel: "RepeatableRead", timeout: 15_000 });
}

async function changeLine(journalId: string, code: string, side: "debit" | "credit", amount: string) {
  const result = await prisma.journalLine.updateMany({
    where: { journalEntryId: journalId, account: { code } },
    data: { [side]: amount },
  });
  expect(result.count).toBe(1);
}

describe("gross source amount reconciliation (real PostgreSQL)", () => {
  afterAll(() => prisma.$disconnect());

  it("accepts real mixed-payment sale, partial return with cost, purchase and all expense channels; detects balanced but wrong gross amounts", async () => {
    const own = await fixture();
    const sale = await own.sale();
    const returned = await own.saleReturn(sale);
    const purchase = await own.purchase();
    const expenses = [
      await own.expense({ channel: "CASH" }),
      await own.expense({ channel: "BANK_TRANSFER" }),
      await own.expense({ channel: "DEBIT_CARD" }),
      await own.expense({ channel: "CREDIT_CARD" }),
    ];
    expect(sale.journal!.lines.reduce((sum, line) => sum.plus(line.debit), decimal("0")).toFixed(2)).toBe("150.00");
    expect(returned.journal!.lines.reduce((sum, line) => sum.plus(line.debit), decimal("0")).toFixed(2)).toBe("75.00");

    expect(await load(own.store.id)).toEqual({ available: true, eligible: 7, checked: 7, total: 0, rows: [] });

    // All four journals remain individually balanced; the existing structural
    // audit cannot discover these wrong amounts by adding opposite sides.
    await changeLine(sale.journal!.id, "100", "debit", "40");
    await changeLine(sale.journal!.id, "600", "credit", "90");
    await changeLine(returned.journal!.id, "108", "credit", "55");
    await changeLine(returned.journal!.id, "610", "debit", "45");
    await changeLine(purchase.journal!.id, "153", "debit", "90");
    await changeLine(purchase.journal!.id, "320", "credit", "110");
    await changeLine(expenses[3].journal!.id, "770", "debit", "11");
    await changeLine(expenses[3].journal!.id, "300.01", "credit", "11");

    // Closing a later period does not erase checks of prior original posts.
    await prisma.store.update({ where: { id: own.store.id }, data: { accountingClosedBefore: new Date("2027-01-01T00:00:00Z") } });
    const counts = async () => Promise.all([prisma.sale.count(), prisma.saleReturn.count(), prisma.purchase.count(),
      prisma.expense.count(), prisma.journalEntry.count(), prisma.journalLine.count(), prisma.auditEvent.count()]);
    const originalCounts = await counts();
    const audit = await loadFinancialAudit(own.store.id);
    expect(audit.journals.total).toBe(0);
    const result = audit.sourceAmounts;
    expect(result).toMatchObject({ available: true, eligible: 7, checked: 7, total: 4 });
    expect(new Map(result.rows.map(row => [row.sourceId, [
      row.sourceType, row.sourceAmount.toFixed(2), row.grossDebit.toFixed(2), row.grossCredit.toFixed(2),
    ]]))).toEqual(new Map([
      [sale.source.id, ["SALE", "120.00", "110.00", "110.00"]],
      [returned.source.id, ["SALE_RETURN", "60.00", "55.00", "55.00"]],
      [purchase.source.id, ["PURCHASE", "120.00", "110.00", "110.00"]],
      [expenses[3].source.id, ["EXPENSE", "12.00", "11.00", "11.00"]],
    ]));
    expect(await counts()).toEqual(originalCounts);
    expect((await prisma.journalLine.findFirstOrThrow({ where: { journalEntryId: sale.journal!.id, account: { code: "100" } } })).debit.toFixed(2)).toBe("40.00");
  });

  it("requires a unique canonical valid same-store journal and does not expose or include foreign or ambiguous legacy records", async () => {
    const own = await fixture(), foreign = await fixture(), legacy = await fixture("LEGACY");
    const wrongExpense = await own.expense({ journalAmount: "1" });
    await foreign.expense({ journalAmount: "1" });
    await own.expense({ createdAt: before, journalAmount: "1" });
    await own.expense({ createdAt: activation, journalAmount: "1" });
    await own.expense({ amount: "0", post: false });
    await own.expense({ channel: null, journalAmount: "1" });
    const missing = await own.expense({ post: false });
    await foreign.expenseJournal(missing.source.id, "1");
    const duplicate = await own.expense({ journalAmount: "1" });
    await own.expenseJournal(duplicate.source.id, "1");
    await own.expense({ key: "MANUAL:" + randomUUID(), journalAmount: "1" });

    const unbalanced = await own.expense({ journalAmount: "1" });
    await changeLine(unbalanced.journal!.id, "770", "debit", "2");
    const foreignAccount = await own.expense({ journalAmount: "1" });
    await prisma.journalLine.updateMany({
      where: { journalEntryId: foreignAccount.journal!.id, credit: { gt: "0" } },
      data: { accountId: (await foreign.account("102")).id },
    });
    const originalMissing = await own.sale(before, false);
    await own.saleReturn(originalMissing, false);
    await own.purchase(false, false);

    expect(await load(legacy.store.id)).toEqual({ available: false, eligible: 0, checked: 0, total: 0, rows: [] });
    const result = await load(own.store.id);
    expect(result).toMatchObject({ available: true, eligible: 6, checked: 1, total: 1 });
    expect(result.rows.map(row => row.sourceId)).toEqual([wrongExpense.source.id]);
  });

  it("counts all amount differences but returns only deterministic bounded details", async () => {
    const own = await fixture();
    const initial = await load(own.store.id);
    expect(initial).toEqual({ available: true, eligible: 0, checked: 0, total: 0, rows: [] });
    let latest = "";
    for (let i = 0; i < SOURCE_AMOUNT_LIMIT + 3; i++) {
      const entry = await own.expense({ createdAt: new Date(after.getTime() + i * 1000), journalAmount: "1" });
      latest = entry.source.id;
    }
    const result = await load(own.store.id);
    expect(result).toMatchObject({ eligible: SOURCE_AMOUNT_LIMIT + 3, checked: SOURCE_AMOUNT_LIMIT + 3, total: SOURCE_AMOUNT_LIMIT + 3 });
    expect(result.rows).toHaveLength(SOURCE_AMOUNT_LIMIT);
    expect(result.rows[0].sourceId).toBe(latest);
  });
});
