"use server";

import { assertCommercialWrite, requireCommercialWrite } from "@/lib/saas/tenant-access";

import { getAccountingReconciliation } from "@/lib/accounting/reconciliation";

import { createHash as cashRequestHash } from "node:crypto";

import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  requireWorkspaceRole,
  requireWorkspaceUser,
} from "@/lib/auth-guard";
import { createCashMovement } from "@/lib/cash";
import { prisma } from "@/lib/prisma";
import { requireOperationalAccounting } from "@/lib/accounting/status";
import { ensureDefaultAccountsInTransaction } from "@/lib/accounting/accounts";
import { createJournalEntry } from "@/lib/accounting/journal";


const MAX_AMOUNT = new Prisma.Decimal("9999999999.99");

function field(formData: FormData, key: string, maxLength: number) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function parseAmount(value: string, allowZero = false) {
  const normalized = value.replace(",", ".");
  if (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(normalized)) return null;
  const amount = new Prisma.Decimal(normalized);
  return amount.lte(MAX_AMOUNT) && (allowZero || amount.greaterThan(0))
    ? amount
    : null;
}



export async function openCashSession(formData: FormData) {
  const user = await requireWorkspaceUser("/cash");
  await requireCommercialWrite(user.storeId, "CASH");
  const openingAmount = parseAmount(field(formData, "openingAmount", 32), true);
  if (!openingAmount) redirect("/cash?error=validation");

  try {
    await prisma.$transaction(async (tx) => {
      const accounting = await requireOperationalAccounting(tx, user.storeId);

      if (accounting.accountingStatus === "ACTIVE") {
        const reconciliation = await getAccountingReconciliation(
          tx,
          user.storeId,
        );

        if (reconciliation.openCashSessions > 0) {
          throw new Error("CASH_ALREADY_OPEN");
        }

        if (!reconciliation.cash.eq(openingAmount)) {
          throw new Error("CASH_OPENING_BALANCE_MISMATCH");
        }
      }

      await tx.cashSession.create({
        data: {
          storeId: user.storeId,
          openedByUserId: user.id,
          openingAmount,
        },
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === "CASH_ALREADY_OPEN") {
      redirect("/cash?error=already-open");
    }

    if (error instanceof Error && error.message === "CASH_OPENING_BALANCE_MISMATCH") {
      redirect("/cash?error=opening-balance");
    }

    if (error instanceof Error && error.message === "ACCOUNTING_TRANSITION_IN_PROGRESS") {
      redirect("/cash?error=accountingTransition");
    }
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      redirect("/cash?error=already-open");
    }
    throw error;
  }

  revalidatePath("/cash");
  redirect("/cash?opened=1");
}

export async function closeCashSession(formData: FormData) {
  const user = await requireWorkspaceUser("/cash");
  const sessionId = field(formData, "sessionId", 200);
  const countedAmount = parseAmount(field(formData, "countedAmount", 32), true);
  const differenceNote = field(formData, "differenceNote", 300);
  if (!sessionId || !countedAmount) redirect("/cash?error=validation");

  const closed = await prisma.$transaction(async (tx) => {
    const accounting = await requireOperationalAccounting(tx, user.storeId);
    const updated = await tx.cashSession.updateMany({
      where: {
        id: sessionId,
        storeId: user.storeId,
        closedAt: null,
      },
      data: {
        closedAt: new Date(),
        closedByUserId: user.id,
        countedAmount,
        activityVersion: { increment: 1 },
      },
    });
    if (updated.count !== 1) return false;

    const session = await tx.cashSession.findFirst({
      where: { id: sessionId, storeId: user.storeId },
      select: { openingAmount: true },
    });
    if (!session) return false;

    const cashMovements = await tx.cashMovement.aggregate({
      where: { cashSessionId: sessionId, storeId: user.storeId, method: "CASH" },
      _sum: { amount: true },
    });
    const expectedAmount = session.openingAmount.add(
      cashMovements._sum.amount ?? new Prisma.Decimal(0),
    );
    const updatedTotals = await tx.cashSession.updateMany({
      where: { id: sessionId, storeId: user.storeId, closedAt: { not: null } },
      data: {
        expectedAmount,
        difference: countedAmount.minus(expectedAmount),
      },
    });
    if (updatedTotals.count !== 1) {
      throw new Error("CASH_CLOSE_FAILED");
    }

    const difference = countedAmount.minus(expectedAmount);
    if (!difference.isZero()) {
      if (user.role !== "OWNER" && user.role !== "MANAGER") throw new Error("CASH_DIFFERENCE_APPROVAL_REQUIRED");
      if (differenceNote.length < 3) throw new Error("CASH_DIFFERENCE_NOTE_REQUIRED");
      await tx.auditEvent.create({ data: {
        storeId: user.storeId, actorUserId: user.id, action: "CASH_CLOSE_DIFFERENCE",
        details: JSON.stringify({ sessionId, expected: expectedAmount.toFixed(2), counted: countedAmount.toFixed(2),
          difference: difference.toFixed(2), note: differenceNote }),
      } });
    }

    if (accounting.accountingStatus === "ACTIVE" && !difference.isZero()) {
      await ensureDefaultAccountsInTransaction(tx, user.storeId);

      await createJournalEntry(tx, {
        storeId: user.storeId,
        userId: user.id,
        description: difference.gt(0) ? "Kasa sayım fazlası" : "Kasa sayım noksanı",
        sourceType: "MANUAL",
        sourceId: sessionId,
        idempotencyKey: `CASH_COUNT:${sessionId}`,
        lines: [
          {
            accountCode: difference.gt(0) ? "100" : "197",
            debit: difference.abs(),
          },
          {
            accountCode: difference.gt(0) ? "397" : "100",
            credit: difference.abs(),
          },
        ],
      });
    }

    return true;
  }).catch((error: unknown) => {
    if (error instanceof Error && error.message === "CASH_DIFFERENCE_APPROVAL_REQUIRED") redirect("/cash?error=difference-role");
    if (error instanceof Error && error.message === "CASH_DIFFERENCE_NOTE_REQUIRED") redirect("/cash?error=difference-note");
    if (error instanceof Error && error.message === "ACCOUNTING_TRANSITION_IN_PROGRESS") {
      redirect("/cash?error=accountingTransition");
    }
    throw error;
  });

  if (!closed) redirect("/cash?error=not-open");
  revalidatePath("/cash");
  revalidatePath("/accounting");
  redirect("/cash?closed=1");
}

export async function createExpenseCategory(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/cash");
  await requireCommercialWrite(user.storeId, "CASH");
  const name = field(formData, "name", 80);
  if (name.length < 2) redirect("/cash?error=validation");

  try {
    await prisma.expenseCategory.create({
      data: { storeId: user.storeId, name },
    });
  } catch (error) {
    if (error instanceof Error && error.message === "ACCOUNTING_TRANSITION_IN_PROGRESS") {
      redirect("/cash?error=accountingTransition");
    }
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      redirect("/cash?error=duplicate-category");
    }
    throw error;
  }
  revalidatePath("/cash");
  redirect("/cash?category=created");
}

export async function updateExpenseCategory(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/cash");
  await requireCommercialWrite(user.storeId, "CASH");
  const categoryId = field(formData, "categoryId", 200);
  const name = field(formData, "name", 80);
  if (!categoryId || name.length < 2) redirect("/cash?error=validation");

  try {
    const updated = await prisma.expenseCategory.updateMany({
      where: { id: categoryId, storeId: user.storeId, active: true },
      data: { name },
    });
    if (updated.count !== 1) redirect("/cash?error=notfound");
  } catch (error) {
    if (error instanceof Error && error.message === "ACCOUNTING_TRANSITION_IN_PROGRESS") {
      redirect("/cash?error=accountingTransition");
    }
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      redirect("/cash?error=duplicate-category");
    }
    throw error;
  }
  revalidatePath("/cash");
  redirect("/cash?category=updated");
}

export async function archiveExpenseCategory(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/cash");
  await requireCommercialWrite(user.storeId, "CASH");
  const categoryId = field(formData, "categoryId", 200);
  if (!categoryId) redirect("/cash?error=validation");
  const result = await prisma.expenseCategory.updateMany({
    where: { id: categoryId, storeId: user.storeId, active: true },
    data: { active: false },
  });
  if (result.count !== 1) redirect("/cash?error=notfound");
  revalidatePath("/cash");
  redirect("/cash?category=archived");
}

export async function restoreExpenseCategory(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/cash");
  await requireCommercialWrite(user.storeId, "CASH");
  const categoryId = field(formData, "categoryId", 200);
  if (!categoryId) redirect("/cash?error=validation");
  const result = await prisma.expenseCategory.updateMany({
    where: { id: categoryId, storeId: user.storeId, active: false },
    data: { active: true },
  });
  if (result.count !== 1) redirect("/cash?error=notfound");
  revalidatePath("/cash");
  redirect("/cash?category=restored");
}

type CashCommandScope = {
  storeId: string;
  userId: string;
  kind: "expense" | "movement";
  sessionId: string | null;
};

type CashReceipt = {
  status: "confirmed" | "rejected" | "unresolved";
  key: string;
  reason?: string;
};

function matchesCashScope(scope: CashCommandScope, user: { storeId: string; id: string }, kind: CashCommandScope["kind"]) {
  return scope?.storeId === user.storeId && scope.userId === user.id && scope.kind === kind
    && (scope.sessionId === null || typeof scope.sessionId === "string" && scope.sessionId.length > 0 && scope.sessionId.length <= 200);
}

function cashFailure(scope: CashCommandScope | undefined, key: string, reason: string): CashReceipt {
  if (scope === undefined) redirect(`/cash?error=${reason}`);
  const ambiguous = reason === "scope" || reason === "idempotency" || reason === "subscription";
  return { status: ambiguous ? "unresolved" : "rejected", key, reason };
}

async function prepareCashCommand(tx: Prisma.TransactionClient, storeId: string, journalKey: string,
  fingerprint: string, cashScope?: CashCommandScope) {
  // Serialize retries even before the first transaction has a journal row to lock.
  const lockKey = JSON.stringify([storeId, journalKey]);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
  const existing = await tx.journalEntry.findUnique({
    where: { storeId_idempotencyKey: { storeId, idempotencyKey: journalKey } },
    select: { status: true, reference: true },
  });
  if (existing) {
    if (existing.status === "POSTED" && existing.reference === fingerprint) return "replayed";
    throw new Error("CASH_IDEMPOTENCY_CONFLICT");
  }
  await requireOperationalAccounting(tx, storeId);
  if (cashScope) {
    if (!cashScope.sessionId) throw new Error("CASH_SESSION_REQUIRED");
    const open = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "CashSession" WHERE id = ${cashScope.sessionId}
        AND "storeId" = ${storeId} AND "closedAt" IS NULL FOR UPDATE
    `;
    if (!open.length) throw new Error("CASH_SESSION_CHANGED");
  }
  return "new";
}

export async function recordExpense(formData: FormData, scope?: CashCommandScope): Promise<CashReceipt> {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/cash");
  const categoryId = field(formData, "categoryId", 200);
  const amount = parseAmount(field(formData, "amount", 32));
  const channelValue = field(formData, "method", 16);
  const channel =
    channelValue === "CASH" ||
    channelValue === "BANK_TRANSFER" ||
    channelValue === "DEBIT_CARD" ||
    channelValue === "CREDIT_CARD"
      ? channelValue
      : null;

  const method =
    channel === "CASH" ? "CASH" :
    channel === "BANK_TRANSFER" ? null :
    channel ? "CARD" : null;
  const note = field(formData, "note", 300);
  const requestId = field(formData, "idempotencyKey", 36);

  if (scope !== undefined && !matchesCashScope(scope, user, "expense")) return cashFailure(scope, requestId, "scope");

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return cashFailure(scope, requestId, "validation");
  }

  if (!categoryId || !amount || !channel) return cashFailure(scope, requestId, "validation");

  const journalKey = `EXPENSE_REQUEST:${requestId}`;

  const fingerprint = cashRequestHash("sha256")
    .update(JSON.stringify({
      userId: user.id,
      amount: amount.toFixed(2),
      categoryId, channel, note,
      ...(scope && channel === "CASH" ? { sessionId: scope.sessionId } : {}),
    }))
    .digest("hex");

  try {
    await prisma.$transaction(async (tx) => {
      if (await prepareCashCommand(tx, user.storeId, journalKey, fingerprint, channel === "CASH" ? scope : undefined) === "replayed") return;
      await assertCommercialWrite(tx, user.storeId, "CASH");

      const category = await tx.expenseCategory.findFirst({
        where: { id: categoryId, storeId: user.storeId, active: true },
        select: { id: true },
      });
      if (!category) throw new Error("INVALID_CATEGORY");

      const expense = await tx.expense.create({
        data: {
          storeId: user.storeId,
          categoryId,
          userId: user.id,
          amount,
          method,
          paymentChannel: channel,
          note: note || null,
        },
        select: { id: true },
      });
      await tx.auditEvent.create({ data: {
        storeId: user.storeId, actorUserId: user.id, action: "EXPENSE_RECORDED",
        details: JSON.stringify({ expenseId: expense.id, categoryId, channel, amount: amount.toFixed(2) }),
      } });
      if (channel === "CASH") {
        await createCashMovement(tx, {
          storeId: user.storeId,
          userId: user.id,
          type: "EXPENSE",
          method: "CASH",
          amount: amount.negated(),
          note,
          expenseId: expense.id,
        });
      }

      await ensureDefaultAccountsInTransaction(tx, user.storeId);

      await createJournalEntry(tx, {
        storeId: user.storeId,
        userId: user.id,
        description: "İşletme gideri",
        sourceType: "EXPENSE",
        sourceId: expense.id,
        reference: fingerprint,
        idempotencyKey: journalKey,
        lines: [
          { accountCode: "770", debit: amount },
          {
            accountCode:
              channel === "CASH" ? "100" :
              channel === "CREDIT_CARD" ? "300.01" : "102",
            credit: amount,
          },
        ],
      });
    });
  } catch (error) {
    if (error instanceof Error && ["SAAS_READ_ONLY", "SAAS_MODULE_UNAVAILABLE"].includes(error.message)) return cashFailure(scope, requestId, "subscription");
    if (error instanceof Error && error.message === "CASH_IDEMPOTENCY_CONFLICT") {
      return cashFailure(scope, requestId, "idempotency");
    }

    if (error instanceof Error && error.message === "ACCOUNTING_TRANSITION_IN_PROGRESS") {
      return cashFailure(scope, requestId, "accountingTransition");
    }
    if (error instanceof Error && error.message === "INVALID_CATEGORY") {
      return cashFailure(scope, requestId, "category");
    }
    if (error instanceof Error && error.message === "CASH_SESSION_CHANGED") return cashFailure(scope, requestId, "session-changed");
    if (error instanceof Error && error.message === "CASH_SESSION_REQUIRED") {
      return cashFailure(scope, requestId, "session-required");
    }
    throw error;
  }
  revalidatePath("/cash");
  revalidatePath("/reports");
  revalidatePath("/accounting");
  revalidatePath("/");
  if (scope !== undefined) return { status: "confirmed", key: requestId };
  redirect("/cash?expense=created");
}

export async function recordCashAdjustment(formData: FormData, scope?: CashCommandScope): Promise<CashReceipt> {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/cash");
  const amount = parseAmount(field(formData, "amount", 32));
  const operation = field(formData, "operation", 32);
  const note = field(formData, "note", 300);
  const requestId = field(formData, "idempotencyKey", 36);

  if (scope !== undefined && !matchesCashScope(scope, user, "movement")) return cashFailure(scope, requestId, "scope");

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return cashFailure(scope, requestId, "validation");
  }


  const operations = {
    BANK_IN: { incoming: true, account: "102", label: "Bankadan kasaya" },
    BANK_OUT: { incoming: false, account: "102", label: "Kasadan bankaya" },
    OWNER_LOAN: { incoming: true, account: "331", label: "Ortaktan borç alındı" },
    OWNER_REPAYMENT: { incoming: false, account: "331", label: "Ortağa borç ödendi" },
    OWNER_ADVANCE: { incoming: false, account: "131", label: "Ortağa borç verildi" },
    OWNER_COLLECTION: { incoming: true, account: "131", label: "Ortaktan alacak tahsilatı" },
  } as const;

  if (
    !amount ||
    note.length < 3 ||
    !Object.prototype.hasOwnProperty.call(operations, operation)
  ) {
    return cashFailure(scope, requestId, "validation");
  }

  const selected = operations[operation as keyof typeof operations];

  const journalKey = `CASH_ADJUSTMENT_REQUEST:${requestId}`;

  const fingerprint = cashRequestHash("sha256")
    .update(JSON.stringify({
      userId: user.id,
      amount: amount.toFixed(2),
      operation, note,
      ...(scope ? { sessionId: scope.sessionId } : {}),
    }))
    .digest("hex");

  try {
    await prisma.$transaction(async (tx) => {
      if (await prepareCashCommand(tx, user.storeId, journalKey, fingerprint, scope) === "replayed") return;
      await assertCommercialWrite(tx, user.storeId, "CASH");


      const movement = await createCashMovement(tx, {
        storeId: user.storeId,
        userId: user.id,
        type: selected.incoming ? "MANUAL_IN" : "MANUAL_OUT",
        method: "CASH",
        amount: selected.incoming ? amount : amount.negated(),
        note: `${selected.label}: ${note}`,
      });

      await ensureDefaultAccountsInTransaction(tx, user.storeId);

      await createJournalEntry(tx, {
        storeId: user.storeId,
        userId: user.id,
        description: selected.label,
        sourceType: "MANUAL",
        sourceId: movement.id,
        reference: fingerprint,
        idempotencyKey: journalKey,
        lines: [
          {
            accountCode: selected.incoming ? "100" : selected.account,
            debit: amount,
          },
          {
            accountCode: selected.incoming ? selected.account : "100",
            credit: amount,
          },
        ],
      });
    });
  } catch (error) {
    if (error instanceof Error && ["SAAS_READ_ONLY", "SAAS_MODULE_UNAVAILABLE"].includes(error.message)) return cashFailure(scope, requestId, "subscription");
    if (error instanceof Error && error.message === "CASH_IDEMPOTENCY_CONFLICT") {
      return cashFailure(scope, requestId, "idempotency");
    }

    if (error instanceof Error && error.message === "ACCOUNTING_TRANSITION_IN_PROGRESS") {
      return cashFailure(scope, requestId, "accountingTransition");
    }
    if (error instanceof Error && error.message === "CASH_SESSION_CHANGED") return cashFailure(scope, requestId, "session-changed");
    if (error instanceof Error && error.message === "CASH_SESSION_REQUIRED") {
      return cashFailure(scope, requestId, "session-required");
    }
    throw error;
  }

  revalidatePath("/cash");
  revalidatePath("/reports");
  revalidatePath("/accounting");
  if (scope !== undefined) return { status: "confirmed", key: requestId };
  redirect("/cash?movement=created");
}
