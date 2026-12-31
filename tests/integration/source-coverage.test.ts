import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import "./safety";

vi.mock("server-only", () => ({}));

import { prisma } from "@/lib/prisma";
import { getSourceCoverage, SOURCE_COVERAGE_LIMIT } from "@/lib/accounting/source-coverage";

const activation = new Date("2026-01-02T12:00:00Z");
const before = new Date("2026-01-01T12:00:00Z");
const after = new Date("2026-01-03T12:00:00Z");

type SourceKind = "SALE" | "SALE_RETURN" | "PURCHASE" | "EXPENSE";

async function fixture(status: "ACTIVE" | "LEGACY" | "PREPARING" = "ACTIVE") {
  const store = await prisma.store.create({
    data: {
      name: "Source coverage " + randomUUID(),
      accountingStatus: status,
      accountingActivatedAt: status === "ACTIVE" ? activation : null,
    },
  });
  const storeId = store.id;
  const owner = await prisma.user.create({
    data: { storeId, role: "OWNER", name: "Source coverage owner",
      email: randomUUID() + "@example.invalid", passwordHash: "test-only" },
  });
  const product = await prisma.product.create({
    data: { storeId, name: "Synthetic stock product", purchasePrice: "0", salePrice: "100" },
  });
  const supplier = await prisma.supplier.create({ data: { storeId, name: "Synthetic supplier" } });
  const category = await prisma.expenseCategory.create({ data: { storeId, name: "Synthetic expense category" } });
  const debit = await prisma.chartOfAccount.create({ data: { storeId, name: "Debit", code: "100", type: "ASSET" } });
  const credit = await prisma.chartOfAccount.create({ data: { storeId, name: "Credit", code: "600", type: "REVENUE" } });

  let entryNumber = 0;
  async function sale(createdAt = after, total = "100.00", status: "COMPLETED" | "RETURNED" | "VOIDED" = "COMPLETED") {
    return prisma.sale.create({
      data: {
        storeId, userId: owner.id, createdAt, status, total, subtotal: total, paymentMethod: "CASH",
        items: { create: { productId: product.id, productName: product.name, quantity: "1",
          unitPrice: total, unitCost: "0", costAmount: "0", lineTotal: total } },
        ...(Number(total) > 0 ? { payments: { create: { storeId, method: "CASH", amount: total } } } : {}),
      },
      include: { items: true },
    });
  }
  async function saleReturn(original: Awaited<ReturnType<typeof sale>>, createdAt = after, total = "10.00") {
    return prisma.saleReturn.create({
      data: {
        storeId, userId: owner.id, saleId: original.id, createdAt, total, method: "CASH", type: "RETURN",
        items: { create: { saleItemId: original.items[0].id, productName: product.name,
          quantity: "0.1", lineTotal: total, costAmount: "0" } },
      },
    });
  }
  async function purchase(createdAt = after, invoiceDate = before, completeTax = true) {
    return prisma.purchase.create({
      data: {
        storeId, userId: owner.id, supplierId: supplier.id, createdAt, invoiceDate, total: "50",
        netAmount: completeTax ? "50" : null, vatAmount: completeTax ? "0" : null,
        items: { create: { productId: product.id, productName: product.name, unit: "PIECE",
          quantity: "1", unitCost: "50", lineTotal: "50", netAmount: completeTax ? "50" : null,
          vatRate: completeTax ? "0" : null, vatAmount: completeTax ? "0" : null } },
      },
    });
  }
  async function expense(createdAt = after, amount = "10.00") {
    return prisma.expense.create({
      data: { storeId, userId: owner.id, categoryId: category.id, createdAt, amount, paymentChannel: "BANK_TRANSFER" },
    });
  }
  async function journal(sourceType: SourceKind, sourceId: string, opts: {
    status?: "DRAFT" | "POSTED" | "VOID"; idempotencyKey?: string; entryDate?: Date;
  } = {}) {
    return prisma.journalEntry.create({
      data: {
        storeId, entryNumber: ++entryNumber, description: "Synthetic source journal",
        sourceType, sourceId, status: opts.status ?? "POSTED",
        idempotencyKey: opts.idempotencyKey ?? sourceType + ":" + sourceId,
        entryDate: opts.entryDate ?? after,
        lines: { create: [
          { accountId: debit.id, debit: "10", credit: "0" },
          { accountId: credit.id, debit: "0", credit: "10" },
        ] },
      },
    });
  }
  return { store, owner, sale, saleReturn, purchase, expense, journal };
}

async function load(storeId: string) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return getSourceCoverage(tx, storeId);
  }, { isolationLevel: "RepeatableRead", timeout: 15_000 });
}

describe("financial source coverage (real PostgreSQL)", () => {
  afterAll(() => prisma.$disconnect());

  it("finds missing and duplicate committed source links, ignores drafts, voids, foreign rows and legacy/zero events", async () => {
    const own = await fixture(), foreign = await fixture();
    const oldWithoutJournal = await own.sale(before);
    const oldWithJournal = await own.sale(before);
    await own.journal("SALE", oldWithJournal.id, { entryDate: before });
    await own.sale(activation); // ambiguous equal-timestamp transition edge
    await own.sale(after, "0.00");
    const missingSale = await own.sale(after, "100", "VOIDED"); // original posting is still required
    // Draft/void or same source id under a foreign store cannot satisfy a source.
    await own.journal("SALE", missingSale.id, { status: "DRAFT" });
    await own.journal("SALE", missingSale.id, { status: "VOID", idempotencyKey: "void:" + missingSale.id });
    await foreign.journal("SALE", missingSale.id);

    const duplicateSale = await own.sale();
    await own.journal("SALE", duplicateSale.id);
    await own.journal("SALE", duplicateSale.id, { idempotencyKey: "extra:" + duplicateSale.id });
    const correctSale = await own.sale(after, "100", "RETURNED");
    await own.journal("SALE", correctSale.id);

    const correctReturn = await own.saleReturn(correctSale);
    await own.journal("SALE_RETURN", correctReturn.id);
    const missingReturn = await own.saleReturn(oldWithJournal);
    await own.saleReturn(oldWithoutJournal); // legitimately skipped by postReturnAccounting
    await own.saleReturn(correctSale, after, "0.00");
    const oldReturn = await own.saleReturn(oldWithJournal, before);
    await own.saleReturn(await foreign.sale()); // malformed cross-store parent, not an eligible own return
    // A wrong canonical key is not proof of an original journal and current
    // postReturnAccounting would intentionally skip its return.
    const noncanonicalOriginal = await own.sale(before);
    await own.journal("SALE", noncanonicalOriginal.id, { idempotencyKey: "other:" + noncanonicalOriginal.id });
    await own.saleReturn(noncanonicalOriginal);

    await own.purchase(before);
    await own.purchase(after, before, false); // absent tax details, coverage not asserted
    const missingPurchase = await own.purchase(); // invoice date before activation, registered afterwards
    const correctPurchase = await own.purchase();
    await own.journal("PURCHASE", correctPurchase.id, { entryDate: before });

    await own.expense(before);
    await own.expense(after, "0.00");
    const missingExpense = await own.expense();
    const correctExpense = await own.expense();
    await own.journal("EXPENSE", correctExpense.id, { idempotencyKey: "EXPENSE_REQUEST:" + randomUUID() });
    await foreign.sale();
    await foreign.purchase();
    const foreignExpense = await foreign.expense();

    // Closing a later period must not erase historical missing-source findings.
    await prisma.store.update({ where: { id: own.store.id },
      data: { accountingClosedBefore: new Date("2026-02-01T00:00:00Z") } });

    const counts = async () => Promise.all([
      prisma.sale.count(), prisma.saleReturn.count(), prisma.purchase.count(),
      prisma.expense.count(), prisma.journalEntry.count(), prisma.auditEvent.count(),
    ]);
    const originalCounts = await counts();
    const result = await load(own.store.id);

    expect(result.available).toBe(true);
    expect(result.activatedAt?.toISOString()).toBe(activation.toISOString());
    expect(result.total).toBe(5);
    expect(new Map(result.rows.map(row => [row.sourceId, [row.sourceType, row.postedCount, row.amount.toFixed(2)]])))
      .toEqual(new Map([
        [missingSale.id, ["SALE", 0, "100.00"]],
        [duplicateSale.id, ["SALE", 2, "100.00"]],
        [missingReturn.id, ["SALE_RETURN", 0, "10.00"]],
        [missingPurchase.id, ["PURCHASE", 0, "50.00"]],
        [missingExpense.id, ["EXPENSE", 0, "10.00"]],
      ]));
    expect(result.rows.some(row => row.sourceId === oldReturn.id || row.sourceId === foreignExpense.id)).toBe(false);
    expect(await counts()).toEqual(originalCounts);
  });

  it("is unavailable when accounting is not activated, rather than claiming a clean source audit", async () => {
    const legacy = await fixture("LEGACY"), preparing = await fixture("PREPARING");
    await legacy.sale();
    await preparing.expense();
    for (const store of [legacy.store, preparing.store]) {
      expect(await load(store.id)).toEqual({ available: false, activatedAt: null, total: 0, rows: [] });
    }
  });

  it("reports exact total with bounded deterministic details", async () => {
    const own = await fixture();
    const initial = await load(own.store.id);
    expect(initial.available).toBe(true);
    expect(initial.total).toBe(0);
    expect(initial.rows).toEqual([]);
    for (let i = 0; i < SOURCE_COVERAGE_LIMIT + 3; i++) {
      await own.expense(new Date(after.getTime() + i * 1000));
    }
    const result = await load(own.store.id);
    expect(result.total).toBe(SOURCE_COVERAGE_LIMIT + 3);
    expect(result.rows).toHaveLength(SOURCE_COVERAGE_LIMIT);
    expect(result.rows[0].createdAt.getTime()).toBe(after.getTime() + (SOURCE_COVERAGE_LIMIT + 2) * 1000);
  });
});
