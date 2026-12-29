"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { reverseOpeningEntry } from "@/lib/accounting/opening-reversal";
import { postOpeningDifference } from "@/lib/accounting/opening-reconciliation";
import { Prisma } from "@/generated/prisma/client";
import {
  initializeStockValuation,
  reverseOpeningStock,
} from "@/lib/accounting/opening-stock";

import { getAccountingStatus } from "@/lib/accounting/status";
import { getAccountingReconciliation } from "@/lib/accounting/reconciliation";


import { requireRole } from "@/lib/auth-guard";
import { ensureDefaultAccounts, verifyActivationAccounts } from "@/lib/accounting/accounts";

export async function initializeAccounting() {
  const user = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(user.storeId, "ACCOUNTING");

  await ensureDefaultAccounts(user.storeId);

  revalidatePath("/accounting");
}

export async function closeAccountingPeriod(formData: FormData) {
  const user = await requireRole(["OWNER"]);
  const through = formData.get("through");
  if (typeof through !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(through) || formData.get("confirmed") !== "yes") {
    throw new Error("INVALID_ACCOUNTING_PERIOD");
  }
  const utcDay = new Date(`${through}T00:00:00.000Z`);
  if (!Number.isFinite(utcDay.getTime()) || utcDay.toISOString().slice(0, 10) !== through) {
    throw new Error("INVALID_ACCOUNTING_PERIOD");
  }
  // Store timestamps are UTC. Close through the end of the selected Istanbul day.
  const before = new Date(utcDay.getTime() + 21 * 60 * 60 * 1000);
  if (before > new Date()) throw new Error("ACCOUNTING_PERIOD_STILL_OPEN");
  await prisma.$transaction(async tx => {
    const store = await getAccountingStatus(tx, user.storeId);
    if (store.accountingStatus !== "ACTIVE" || !store.accountingActivatedAt) throw new Error("ACCOUNTING_NOT_ACTIVE");
    if (store.accountingClosedBefore && before <= store.accountingClosedBefore) return;
    await tx.store.update({ where: { id: user.storeId }, data: { accountingClosedBefore: before } });
    await tx.auditEvent.create({ data: {
      storeId: user.storeId, actorUserId: user.id, action: "ACCOUNTING_PERIOD_CLOSED",
      details: JSON.stringify({ through, before: before.toISOString(), previous: store.accountingClosedBefore }),
    } });
  });
  revalidatePath("/accounting");
}

export async function beginAccountingTransition(formData: FormData) {
  const user = await requireRole(["OWNER"]);
  await requireCommercialWrite(user.storeId, "ACCOUNTING");

  if (formData.get("confirmed") !== "yes") {
    throw new Error("ACCOUNTING_CONFIRMATION_REQUIRED");
  }

  await prisma.$transaction(async (tx) => {
    const store = await getAccountingStatus(tx, user.storeId);

    if (store.accountingStatus !== "LEGACY") {
      throw new Error("INVALID_ACCOUNTING_STATUS");
    }

    const openSessions = await tx.cashSession.count({
      where: {
        storeId: user.storeId,
        closedAt: null,
      },
    });

    if (openSessions > 0) {
      throw new Error("CLOSE_CASH_SESSION_FIRST");
    }

    const existingValuation = await tx.inventory.count({
      where: {
        storeId: user.storeId,
        OR: [
          { inventoryValue: { not: null } },
          { averageCost: { not: null } },
        ],
      },
    });

    if (existingValuation > 0) {
      throw new Error("EXISTING_STOCK_VALUATION");
    }

    await tx.store.update({
      where: { id: user.storeId },
      data: { accountingStatus: "PREPARING" },
    });

    await tx.auditEvent.create({
      data: {
        storeId: user.storeId,
        actorUserId: user.id,
        action: "ACCOUNTING_TRANSITION_STARTED",
        details: JSON.stringify({
          previousStatus: "LEGACY",
          newStatus: "PREPARING",
          confirmed: true,
        }),
      },
    });
  });

  revalidatePath("/accounting");
}

/** Batch only genuinely empty, unvalued inventory. Never infer a cost for stock on hand. */
export async function valueEmptyOpeningStock(formData: FormData) {
  const user = await requireRole(["OWNER"]);
  await requireCommercialWrite(user.storeId, "ACCOUNTING");
  if (formData.get("confirmed") !== "yes") {
    throw new Error("ACCOUNTING_CONFIRMATION_REQUIRED");
  }

  await prisma.$transaction(async tx => {
    const store = await getAccountingStatus(tx, user.storeId);
    if (store.accountingStatus !== "PREPARING") {
      throw new Error("ACCOUNTING_NOT_PREPARING");
    }

    const empty = await tx.inventory.findMany({
      where: {
        storeId: user.storeId,
        quantity: 0,
        inventoryValue: null,
        averageCost: null,
        product: { storeId: user.storeId },
      },
      orderBy: [{ productId: "asc" }],
      take: 100,
      select: { productId: true },
    });

    for (const item of empty) {
      await initializeStockValuation(tx, {
        storeId: user.storeId,
        userId: user.id,
        productId: item.productId,
        expectedQuantity: new Prisma.Decimal(0),
        unitCost: new Prisma.Decimal(0),
        note: "Sıfır miktarlı stok için toplu açılış değerlemesi",
      });
    }

    if (empty.length > 0) {
      await tx.auditEvent.create({
        data: {
          storeId: user.storeId,
          actorUserId: user.id,
          action: "ACCOUNTING_EMPTY_STOCK_BATCH_VALUED",
          details: JSON.stringify({ count: empty.length, productIds: empty.map(item => item.productId) }),
        },
      });
    }
  }, { timeout: 60000 });

  revalidatePath("/accounting");
  revalidatePath("/products");
  revalidatePath("/stock");
  revalidatePath("/reports");
  revalidatePath("/");
}

export async function valueOpeningStock(formData: FormData) {
  const user = await requireRole(["OWNER"]);
  await requireCommercialWrite(user.storeId, "ACCOUNTING");

  const productId = String(formData.get("productId") ?? "").trim();
  const quantity = String(formData.get("quantity") ?? "").trim();
  const unitCost = String(formData.get("unitCost") ?? "").trim().replace(",", ".");
  const note = String(formData.get("note") ?? "").trim();

  if (
    !productId ||
    productId.length > 200 ||
    !/^\d{1,9}(\.\d{1,3})?$/.test(quantity) ||
    !/^\d{1,10}(\.\d{1,6})?$/.test(unitCost) ||
    note.length < 3 ||
    note.length > 300
  ) {
    throw new Error("INVALID_OPENING_STOCK");
  }

  const expectedQuantity = new Prisma.Decimal(quantity);
  const cost = new Prisma.Decimal(unitCost);

  if (expectedQuantity.gt(0) && cost.lte(0)) {
    throw new Error("OPENING_COST_REQUIRED");
  }

  await prisma.$transaction(async (tx) => {
    await initializeStockValuation(tx, {
      storeId: user.storeId,
      userId: user.id,
      productId,
      expectedQuantity,
      unitCost: cost,
      note,
    });
  });

  revalidatePath("/accounting");
  revalidatePath("/products");
  revalidatePath("/stock");
  revalidatePath("/reports");
  revalidatePath("/");
}


export async function reconcileOpeningBalance(formData: FormData) {
  const user = await requireRole(["OWNER"]);
  await requireCommercialWrite(user.storeId, "ACCOUNTING");

  const accountCode = String(formData.get("accountCode") ?? "");
  const offsetAccountCode = String(formData.get("offsetAccountCode") ?? "");
  const difference = String(formData.get("difference") ?? "");
  const note = String(formData.get("note") ?? "").trim();

  if (
    (accountCode !== "153" &&
      accountCode !== "120" &&
      accountCode !== "320") ||
    !offsetAccountCode ||
    offsetAccountCode.length > 32 ||
    !/^-?\d{1,18}(\.\d{1,2})?$/.test(difference) ||
    note.length < 10 ||
    note.length > 300 ||
    formData.get("confirmed") !== "yes"
  ) {
    throw new Error("INVALID_OPENING_RECONCILIATION");
  }

  await prisma.$transaction(async (tx) => {
    await postOpeningDifference(tx, {
      storeId: user.storeId,
      userId: user.id,
      accountCode,
      offsetAccountCode,
      expectedDifference: new Prisma.Decimal(difference),
      note,
    });
  });

  revalidatePath("/accounting");
}

export async function activateAccounting(formData: FormData) {
  const user = await requireRole(["OWNER"]);
  await requireCommercialWrite(user.storeId, "ACCOUNTING");

  function readBalance(key: string) {
    const value = String(formData.get(key) ?? "")
      .trim()
      .replace(",", ".");

    if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) {
      throw new Error("INVALID_CONFIRMED_BALANCE");
    }

    return new Prisma.Decimal(value);
  }

  const cash = readBalance("cash");
  const bank = readBalance("bank");
  const pos = readBalance("pos");

  if (formData.get("confirmed") !== "yes") {
    throw new Error("ACCOUNTING_CONFIRMATION_REQUIRED");
  }

  await prisma.$transaction(async (tx) => {
    const store = await getAccountingStatus(tx, user.storeId);

    if (store.accountingStatus !== "PREPARING") {
      throw new Error("ACCOUNTING_NOT_PREPARING");
    }

    const result = await getAccountingReconciliation(
      tx,
      user.storeId,
    );

    if (
      result.missingInventoryCount !== 0 ||
      result.invalidInventoryCount !== 0 ||
      result.invalidJournalCount !== 0 ||
      Object.values(result.productCredit).some(count => count !== 0) ||
      result.positionControls.some(control => !control.difference.isZero()) ||
      !result.journalDifference.isZero() ||
      result.unvaluedStockCount !== 0 ||
      result.openCashSessions !== 0 ||
      !result.stock.difference.isZero() ||
      !result.customers.difference.isZero() ||
      !result.suppliers.difference.isZero()
    ) {
      throw new Error("ACCOUNTING_RECONCILIATION_INCOMPLETE");
    }

    if (
      !result.cash.eq(cash) ||
      !result.bank.eq(bank) ||
      !result.pos.eq(pos)
    ) {
      throw new Error("FINANCIAL_BALANCE_MISMATCH");
    }

    await verifyActivationAccounts(tx, user.storeId);

    const updated = await tx.store.updateMany({
      where: {
        id: user.storeId,
        accountingStatus: "PREPARING",
      },
      data: {
        accountingStatus: "ACTIVE",
        accountingActivatedAt: new Date(),
      },
    });

    if (updated.count !== 1) {
      throw new Error("ACCOUNTING_ACTIVATION_FAILED");
    }

    await tx.auditEvent.create({
      data: {
        storeId: user.storeId,
        actorUserId: user.id,
        action: "ACCOUNTING_ACTIVATED",
        details: JSON.stringify({
          version: 1,
          previousStatus: "PREPARING",
          newStatus: "ACTIVE",
          confirmed: true,
          confirmedAt: new Date().toISOString(),
          balances: {
            cash: cash.toFixed(2),
            bank: bank.toFixed(2),
            pos: pos.toFixed(2),
            inventory: result.stock.actual.toFixed(2),
            customers: result.customers.actual.toFixed(2),
            suppliers: result.suppliers.actual.toFixed(2),
          },
          reconciliation: {
            stockDifference: result.stock.difference.toFixed(2),
            customerDifference: result.customers.difference.toFixed(2),
            supplierDifference: result.suppliers.difference.toFixed(2),
            unvaluedStockCount: result.unvaluedStockCount,
            openCashSessions: result.openCashSessions,
          },
        }),
      },
    });
  });

  revalidatePath("/", "layout");
}

export async function reconcileFinancialBalance(formData: FormData) {
  const user = await requireRole(["OWNER"]);
  await requireCommercialWrite(user.storeId, "ACCOUNTING");

  const accountCode = String(formData.get("accountCode") ?? "");
  const offsetAccountCode = String(formData.get("offsetAccountCode") ?? "");
  const balance = String(formData.get("balance") ?? "").trim().replace(",", ".");
  const expectedBalance = String(formData.get("expectedBalance") ?? "");
  const note = String(formData.get("note") ?? "").trim();

  if (
    (accountCode !== "100" &&
      accountCode !== "102" &&
      accountCode !== "108") ||
    !offsetAccountCode ||
    offsetAccountCode.length > 32 ||
    !/^\d{1,12}(\.\d{1,2})?$/.test(balance) ||
    !/^-?\d{1,18}(\.\d{1,2})?$/.test(expectedBalance) ||
    note.length < 10 ||
    note.length > 300 ||
    formData.get("confirmed") !== "yes"
  ) {
    throw new Error("INVALID_FINANCIAL_RECONCILIATION");
  }

  const confirmedBalance = new Prisma.Decimal(balance);

  await prisma.$transaction(async (tx) => {
    const store = await getAccountingStatus(tx, user.storeId);

    if (store.accountingStatus !== "PREPARING") {
      throw new Error("ACCOUNTING_NOT_PREPARING");
    }

    const result = await getAccountingReconciliation(tx, user.storeId);

    const currentBalance = {
      "100": result.cash,
      "102": result.bank,
      "108": result.pos,
    }[accountCode];

    if (!currentBalance.eq(expectedBalance)) {
      throw new Error("FINANCIAL_BALANCE_CHANGED");
    }

    await postOpeningDifference(tx, {
      storeId: user.storeId,
      userId: user.id,
      accountCode,
      offsetAccountCode,
      confirmedBalance,
      expectedDifference: confirmedBalance.minus(currentBalance),
      note,
    });
  });

  revalidatePath("/accounting");
}


export async function reverseOpeningBalance(formData: FormData) {
  const user = await requireRole(["OWNER"]);

  const entryId = String(formData.get("entryId") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();

  if (
    !entryId ||
    entryId.length > 200 ||
    note.length < 10 ||
    note.length > 300 ||
    formData.get("confirmed") !== "yes"
  ) {
    throw new Error("INVALID_OPENING_REVERSAL");
  }

  await prisma.$transaction(async (tx) => {
    await reverseOpeningEntry(tx, {
      storeId: user.storeId,
      userId: user.id,
      entryId,
      note,
    });
  });

  revalidatePath("/accounting");
}

export async function cancelAccountingTransition(formData: FormData) {
  const user = await requireRole(["OWNER"]);
  const note = String(formData.get("note") ?? "").trim();

  if (
    note.length < 10 ||
    note.length > 300 ||
    formData.get("confirmed") !== "yes"
  ) {
    throw new Error("INVALID_TRANSITION_CANCELLATION");
  }

  await prisma.$transaction(async (tx) => {
    const store = await getAccountingStatus(tx, user.storeId);

    if (store.accountingStatus !== "PREPARING") {
      throw new Error("ACCOUNTING_NOT_PREPARING");
    }

    const partyOpeningWhere = {
      storeId: user.storeId, balance: { not: 0 }, ledgerEntries: { some: { type: "OPENING" as const } },
    };
    if (await tx.customer.count({ where: partyOpeningWhere }) || await tx.supplier.count({ where: partyOpeningWhere })) {
      throw new Error("REVERSE_PARTY_OPENING_FIRST");
    }
    if (await tx.partyPositionEvent.count({
      where: { kind: "OPEN", position: { storeId: user.storeId, origin: "OPENING" },
        id: { notIn: (await tx.partyPositionEvent.findMany({
          where: { kind: "REVERSE", position: { storeId: user.storeId }, reversalOf: { not: null } },
          select: { reversalOf: true },
        })).flatMap(event => event.reversalOf ? [event.reversalOf] : []) } },
    })) throw new Error("REVERSE_PARTY_OPENING_FIRST");

    const entries = await tx.journalEntry.findMany({
      where: {
        storeId: user.storeId,
        sourceType: "OPENING_BALANCE",
        status: "POSTED",
        idempotencyKey: {
          startsWith: "OPENING_RECONCILIATION:",
        },
      },
      select: { id: true },
    });

    for (const entry of entries) {
      const reversal = await tx.journalEntry.findUnique({
        where: {
          storeId_idempotencyKey: {
            storeId: user.storeId,
            idempotencyKey: `OPENING_REVERSAL:${entry.id}`,
          },
        },
      });

      if (!reversal || reversal.status !== "POSTED") {
        throw new Error("REVERSE_OPENING_ENTRIES_FIRST");
      }
    }

    const valuedInventory = await tx.inventory.count({
      where: {
        storeId: user.storeId,
        OR: [
          { inventoryValue: { not: null } },
          { averageCost: { not: null } },
        ],
      },
    });

    if (valuedInventory > 0) {
      throw new Error("REVERSE_OPENING_STOCK_FIRST");
    }

    const updated = await tx.store.updateMany({
      where: {
        id: user.storeId,
        accountingStatus: "PREPARING",
      },
      data: {
        accountingStatus: "LEGACY",
        accountingActivatedAt: null,
      },
    });

    if (updated.count !== 1) {
      throw new Error("ACCOUNTING_CANCELLATION_FAILED");
    }

    await tx.auditEvent.create({
      data: {
        storeId: user.storeId,
        actorUserId: user.id,
        action: "ACCOUNTING_TRANSITION_CANCELLED",
        details: JSON.stringify({
          previousStatus: "PREPARING",
          newStatus: "LEGACY",
          note,
        }),
      },
    });
  });

  revalidatePath("/", "layout");
}


export async function undoOpeningStock(formData: FormData) {
  const user = await requireRole(["OWNER"]);

  const productId = String(formData.get("productId") ?? "");
  const movementId = String(formData.get("movementId") ?? "");
  const note = String(formData.get("note") ?? "").trim();

  if (
    !productId ||
    !movementId ||
    productId.length > 200 ||
    movementId.length > 200 ||
    note.length < 10 ||
    note.length > 300 ||
    formData.get("confirmed") !== "yes"
  ) {
    throw new Error("INVALID_STOCK_REVERSAL");
  }

  await prisma.$transaction(async (tx) => {
    await reverseOpeningStock(tx, {
      storeId: user.storeId,
      userId: user.id,
      productId,
      movementId,
      note,
    });
  });

  revalidatePath("/", "layout");
}
