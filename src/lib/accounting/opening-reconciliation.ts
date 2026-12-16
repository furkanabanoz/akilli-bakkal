import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { getAccountingStatus } from "./status";
import { getAccountingReconciliation } from "./reconciliation";
import { ensureDefaultAccountsInTransaction } from "./accounts";
import { createJournalEntry } from "./journal";

type OpeningInput = {
  storeId: string;
  userId: string;
  accountCode: "153" | "120" | "320" | "100" | "102" | "108";
  confirmedBalance?: Prisma.Decimal;
  offsetAccountCode: string;
  expectedDifference: Prisma.Decimal;
  note: string;
};

export async function postOpeningDifference(
  tx: Prisma.TransactionClient,
  input: OpeningInput,
) {
  const store = await getAccountingStatus(tx, input.storeId);

  if (store.accountingStatus !== "PREPARING") {
    throw new Error("ACCOUNTING_NOT_PREPARING");
  }

  const owner = await tx.user.findFirst({
    where: {
      id: input.userId,
      storeId: input.storeId,
      role: "OWNER",
      active: true,
    },
    select: { id: true },
  });

  if (!owner) {
    throw new Error("OPENING_FORBIDDEN");
  }

  const note = input.note.trim();

  if (note.length < 10 || note.length > 300) {
    throw new Error("OPENING_NOTE_REQUIRED");
  }

  const reconciliation = await getAccountingReconciliation(
    tx, input.storeId,
  );

  if (reconciliation.openCashSessions > 0) {
    throw new Error("CLOSE_CASH_SESSION_FIRST");
  }

  if (
    input.accountCode === "153" &&
    reconciliation.unvaluedStockCount > 0
  ) {
    throw new Error("STOCK_VALUATION_INCOMPLETE");
  }

  const financialBalances = {
    "100": reconciliation.cash,
    "102": reconciliation.bank,
    "108": reconciliation.pos,
  };

  const confirmed = input.confirmedBalance;

  if (
    ["100", "102", "108"].includes(input.accountCode) &&
    (
      !confirmed ||
      !confirmed.isFinite() ||
      confirmed.lt(0) ||
      confirmed.decimalPlaces() > 2 ||
      confirmed.gt("999999999999.99")
    )
  ) {
    throw new Error("INVALID_CONFIRMED_BALANCE");
  }

  const differences = {
    "153": reconciliation.stock.difference,
    "120": reconciliation.customers.difference,
    "320": reconciliation.suppliers.difference,
    "100": confirmed?.minus(financialBalances["100"]),
    "102": confirmed?.minus(financialBalances["102"]),
    "108": confirmed?.minus(financialBalances["108"]),
  };

  const difference = differences[input.accountCode];

  if (
    !difference ||
    difference.isZero() ||
    !difference.eq(input.expectedDifference)
  ) {
    throw new Error("OPENING_DIFFERENCE_CHANGED");
  }

  await ensureDefaultAccountsInTransaction(tx, input.storeId);

  const offset = await tx.chartOfAccount.findFirst({
    where: {
      storeId: input.storeId,
      code: input.offsetAccountCode,
      isActive: true,
      type: { in: ["EQUITY", "LIABILITY"] },
    },
  });

  if (
    !offset ||
    ["100", "102", "108", "120", "153", "320"].includes(offset.code)
  ) {
    throw new Error("INVALID_OPENING_OFFSET_ACCOUNT");
  }

  const debitDifference =
    input.accountCode === "320"
      ? difference.negated()
      : difference;

  const amount = debitDifference.abs();

  const prefix = `OPENING_RECONCILIATION:${input.accountCode}`;

  const previous = await tx.journalEntry.findMany({
    where: {
      storeId: input.storeId,
      sourceType: "OPENING_BALANCE",
      OR: [
        { idempotencyKey: prefix },
        { idempotencyKey: { startsWith: `${prefix}:` } },
      ],
    },
    select: { id: true },
  });

  for (const entry of previous) {
    const reversal = await tx.journalEntry.findUnique({
      where: {
        storeId_idempotencyKey: {
          storeId: input.storeId,
          idempotencyKey: `OPENING_REVERSAL:${entry.id}`,
        },
      },
    });

    if (!reversal || reversal.status !== "POSTED") {
      throw new Error("REVERSE_PREVIOUS_OPENING_FIRST");
    }
  }

  return createJournalEntry(tx, {
    storeId: input.storeId,
    userId: input.userId,
    description: `Açılış mutabakatı: ${input.accountCode}`,
    reference: note,
    sourceType: "OPENING_BALANCE",
    sourceId: input.storeId,
    idempotencyKey: `${prefix}:${previous.length + 1}`,
    lines: [
      {
        accountCode: debitDifference.gt(0)
          ? input.accountCode
          : offset.code,
        debit: amount,
      },
      {
        accountCode: debitDifference.gt(0)
          ? offset.code
          : input.accountCode,
        credit: amount,
      },
    ],
  });
}
