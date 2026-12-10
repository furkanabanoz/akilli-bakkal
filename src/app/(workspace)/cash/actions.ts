"use server";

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

function validMethod(value: string): "CASH" | "CARD" | null {
  return value === "CASH" || value === "CARD" ? value : null;
}

export async function openCashSession(formData: FormData) {
  const user = await requireWorkspaceUser("/cash");
  const openingAmount = parseAmount(field(formData, "openingAmount", 32), true);
  if (!openingAmount) redirect("/cash?error=validation");

  try {
    await prisma.cashSession.create({
      data: {
        storeId: user.storeId,
        openedByUserId: user.id,
        openingAmount,
      },
    });
  } catch (error) {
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
  if (!sessionId || !countedAmount) redirect("/cash?error=validation");

  const closed = await prisma.$transaction(async (tx) => {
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
    return updatedTotals.count === 1;
  });

  if (!closed) redirect("/cash?error=not-open");
  revalidatePath("/cash");
  redirect("/cash?closed=1");
}

export async function createExpenseCategory(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/cash");
  const name = field(formData, "name", 80);
  if (name.length < 2) redirect("/cash?error=validation");

  try {
    await prisma.expenseCategory.create({
      data: { storeId: user.storeId, name },
    });
  } catch (error) {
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

export async function recordExpense(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/cash");
  const categoryId = field(formData, "categoryId", 200);
  const amount = parseAmount(field(formData, "amount", 32));
  const method = validMethod(field(formData, "method", 16));
  const note = field(formData, "note", 300);
  if (!categoryId || !amount || !method) redirect("/cash?error=validation");

  try {
    await prisma.$transaction(async (tx) => {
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
          note: note || null,
        },
        select: { id: true },
      });
      await createCashMovement(tx, {
        storeId: user.storeId,
        userId: user.id,
        type: "EXPENSE",
        method,
        amount: amount.negated(),
        note,
        expenseId: expense.id,
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_CATEGORY") {
      redirect("/cash?error=category");
    }
    if (error instanceof Error && error.message === "CASH_SESSION_REQUIRED") {
      redirect("/cash?error=session-required");
    }
    throw error;
  }
  revalidatePath("/cash");
  revalidatePath("/reports");
  redirect("/cash?expense=created");
}

export async function recordCashAdjustment(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/cash");
  const amount = parseAmount(field(formData, "amount", 32));
  const typeValue = field(formData, "type", 20);
  const note = field(formData, "note", 300);
  const type =
    typeValue === "MANUAL_IN" || typeValue === "MANUAL_OUT"
      ? typeValue
      : null;
  if (!amount || !type || note.length < 3) {
    redirect("/cash?error=validation");
  }

  try {
    await prisma.$transaction((tx) =>
      createCashMovement(tx, {
        storeId: user.storeId,
        userId: user.id,
        type,
        method: "CASH",
        amount: type === "MANUAL_IN" ? amount : amount.negated(),
        note,
      }),
    );
  } catch (error) {
    if (error instanceof Error && error.message === "CASH_SESSION_REQUIRED") {
      redirect("/cash?error=session-required");
    }
    throw error;
  }
  revalidatePath("/cash");
  revalidatePath("/reports");
  redirect("/cash?movement=created");
}
