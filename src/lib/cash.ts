import { Prisma } from "@/generated/prisma/client";
import type { Prisma as PrismaTypes } from "@/generated/prisma/client";

export class CashSessionError extends Error {
  constructor() {
    super("CASH_SESSION_REQUIRED");
    this.name = "CashSessionError";
  }
}

export type CashMovementInput = {
  storeId: string;
  userId: string;
  type:
    | "SALE"
    | "RETURN"
    | "CUSTOMER_PAYMENT"
    | "SUPPLIER_PAYMENT"
    | "PURCHASE"
    | "EXPENSE"
    | "MANUAL_IN"
    | "MANUAL_OUT";
  method: "CASH" | "CARD";
  amount: Prisma.Decimal;
  note?: string | null;
  saleId?: string;
  saleReturnId?: string;
  customerLedgerEntryId?: string;
  supplierLedgerEntryId?: string;
  expenseId?: string;
  // Undefined preserves normal direct/legacy callers. Recoverable requests
  // pass the exact original till (or null when none existed).
  expectedSessionId?: string | null;
};


export async function createCashMovement(
  tx: PrismaTypes.TransactionClient,
  input: CashMovementInput,
) {
  if (
    !input.storeId ||
    !input.userId ||
    !input.amount.isFinite() ||
    input.amount.isZero() ||
    input.amount.abs().greaterThan("9999999999.99") ||
    (input.method !== "CASH" && input.method !== "CARD")
  ) {
    throw new Error("INVALID_CASH_MOVEMENT");
  }

  // Açık kasa satırını transaction boyunca kilitle. Recoverable commands
  // must not silently follow a different till after its predecessor closes.
  if (input.expectedSessionId === null) throw new CashSessionError();
  const sessions = input.expectedSessionId === undefined
    ? await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "CashSession"
      WHERE "storeId" = ${input.storeId} AND "closedAt" IS NULL
      FOR UPDATE
    `
    : await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "CashSession"
      WHERE "storeId" = ${input.storeId} AND "id" = ${input.expectedSessionId}
        AND "closedAt" IS NULL
      FOR UPDATE
    `;

  const session = sessions[0];

  if (!session) {
    if (input.expectedSessionId !== undefined) throw new Error("CASH_SESSION_CHANGED");
    throw new CashSessionError();
  }

  const movement = await tx.cashMovement.create({
    data: {
      storeId: input.storeId,
      cashSessionId: session.id,
      userId: input.userId,
      saleId: input.saleId,
      saleReturnId: input.saleReturnId,
      customerLedgerEntryId: input.customerLedgerEntryId,
      supplierLedgerEntryId: input.supplierLedgerEntryId,
      expenseId: input.expenseId,
      type: input.type,
      method: input.method,
      amount: input.amount,
      note: input.note?.trim().slice(0, 300) || null,
    },
    select: { id: true },
  });

  const updated = await tx.cashSession.updateMany({
    where: {
      id: session.id,
      storeId: input.storeId,
      closedAt: null,
    },
    data: {
      activityVersion: { increment: 1 },
    },
  });

  if (updated.count !== 1) {
    throw new CashSessionError();
  }

  return movement;
}

