import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { Prisma as PrismaTypes } from "@/generated/prisma/client";

type JournalLineInput = {
  accountId: string;
  description?: string;
  debit?: number;
  credit?: number;
};

type CreateJournalEntryInput = {
  storeId: string;
  createdByUserId?: string;
  entryNumber: number;
  entryDate?: Date;
  description: string;
  reference?: string;
  idempotencyKey?: string;
  lines: JournalLineInput[];
};

export async function createJournalEntry(
  tx: PrismaTypes.TransactionClient,
  input: CreateJournalEntryInput,
) {
  if (!input.storeId || !input.description.trim()) {
    throw new Error("INVALID_JOURNAL_ENTRY");
  }

  if (!Number.isInteger(input.entryNumber) || input.entryNumber < 1) {
    throw new Error("INVALID_JOURNAL_NUMBER");
  }

  if (!input.lines || input.lines.length < 2) {
    throw new Error("JOURNAL_REQUIRES_TWO_LINES");
  }

  const lines = input.lines.map((line) => {
    const debit = line.debit ?? 0;
    const credit = line.credit ?? 0;

    if (
      !Number.isFinite(debit) ||
      !Number.isFinite(credit) ||
      debit < 0 ||
      credit < 0 ||
      (debit > 0 && credit > 0) ||
      (debit === 0 && credit === 0)
    ) {
      throw new Error("INVALID_JOURNAL_LINE");
    }

    return {
      accountId: line.accountId,
      description: line.description,
      debit: new Prisma.Decimal(debit),
      credit: new Prisma.Decimal(credit),
    };
  });

  const totalDebit = lines.reduce(
    (sum, line) => sum.plus(line.debit),
    new Prisma.Decimal(0),
  );

  const totalCredit = lines.reduce(
    (sum, line) => sum.plus(line.credit),
    new Prisma.Decimal(0),
  );

  if (!totalDebit.equals(totalCredit) || totalDebit.isZero()) {
    throw new Error("JOURNAL_NOT_BALANCED");
  }

  const uniqueAccountIds = [...new Set(lines.map((line) => line.accountId))];

  const accounts = await tx.chartOfAccount.findMany({
    where: {
      storeId: input.storeId,
      isActive: true,
      id: { in: uniqueAccountIds },
    },
    select: { id: true },
  });

  if (accounts.length !== uniqueAccountIds.length) {
    throw new Error("INVALID_JOURNAL_ACCOUNT");
  }

  return tx.journalEntry.create({
    data: {
      storeId: input.storeId,
      createdByUserId: input.createdByUserId,
      entryNumber: input.entryNumber,
      entryDate: input.entryDate,
      description: input.description.trim(),
      reference: input.reference,
      idempotencyKey: input.idempotencyKey,
      lines: {
        create: lines,
      },
    },
    include: {
      lines: true,
    },
  });
}
