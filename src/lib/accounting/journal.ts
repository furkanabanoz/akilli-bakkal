import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { JournalSourceType } from "@/generated/prisma/client";

type JournalLineInput = {
  accountCode: string;
  description?: string;
  debit?: Prisma.Decimal | string | number;
  credit?: Prisma.Decimal | string | number;
};

type JournalEntryInput = {
  storeId: string;
  userId?: string;
  description: string;
  reference?: string;
  sourceType: JournalSourceType;
  sourceId?: string;
  idempotencyKey: string;
  entryDate?: Date;
  lines: JournalLineInput[];
};

export async function createJournalEntry(
  tx: Prisma.TransactionClient,
  input: JournalEntryInput,
) {
  if (
    !input.storeId ||
    !input.description.trim() ||
    !input.idempotencyKey.trim()
  ) {
    throw new Error("INVALID_JOURNAL_INPUT");
  }

  if (input.lines.length < 2) {
    throw new Error("JOURNAL_MINIMUM_TWO_LINES");
  }

  const lines = input.lines.map((line) => {
    const debit = new Prisma.Decimal(line.debit ?? 0);
    const credit = new Prisma.Decimal(line.credit ?? 0);

    if (
      !debit.isFinite() ||
      !credit.isFinite() ||
      debit.isNegative() ||
      credit.isNegative() ||
      debit.decimalPlaces() > 2 ||
      credit.decimalPlaces() > 2 ||
      debit.gte("1000000000000") ||
      credit.gte("1000000000000")
    ) {
      throw new Error("INVALID_JOURNAL_AMOUNT");
    }

    if (
      (debit.gt(0) && credit.gt(0)) ||
      (debit.isZero() && credit.isZero())
    ) {
      throw new Error("INVALID_JOURNAL_LINE");
    }

    return { ...line, debit, credit };
  });

  const totalDebit = lines.reduce(
    (sum, line) => sum.plus(line.debit),
    new Prisma.Decimal(0),
  );

  const totalCredit = lines.reduce(
    (sum, line) => sum.plus(line.credit),
    new Prisma.Decimal(0),
  );

  if (!totalDebit.equals(totalCredit)) {
    throw new Error("UNBALANCED_JOURNAL_ENTRY");
  }

  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtext(${input.storeId})
    )
  `;

  const entryDate = input.entryDate ?? new Date();
  const store = await tx.store.findUniqueOrThrow({
    where: { id: input.storeId }, select: { accountingClosedBefore: true },
  });
  if (store.accountingClosedBefore && entryDate < store.accountingClosedBefore) {
    throw new Error("ACCOUNTING_PERIOD_CLOSED");
  }

  const existing = await tx.journalEntry.findUnique({
    where: {
      storeId_idempotencyKey: {
        storeId: input.storeId,
        idempotencyKey: input.idempotencyKey,
      },
    },
  });

  if (existing) {
    throw new Error("DUPLICATE_JOURNAL_ENTRY");
  }

  if (input.userId) {
    const user = await tx.user.findFirst({
      where: {
        id: input.userId,
        storeId: input.storeId,
        active: true,
      },
      select: { id: true },
    });

    if (!user) {
      throw new Error("INVALID_JOURNAL_USER");
    }
  }

  const codes = [...new Set(
    lines.map((line) => line.accountCode),
  )];

  const accounts = await tx.chartOfAccount.findMany({
    where: {
      storeId: input.storeId,
      code: { in: codes },
      isActive: true,
    },
  });

  const accountMap = new Map(
    accounts.map((account) => [
      account.code,
      account.id,
    ]),
  );

  if (accounts.length !== codes.length) {
    throw new Error("JOURNAL_ACCOUNT_NOT_FOUND");
  }

  const lastEntry = await tx.journalEntry.aggregate({
    where: { storeId: input.storeId },
    _max: { entryNumber: true },
  });

  const entryNumber =
    (lastEntry._max.entryNumber ?? 0) + 1;

  return tx.journalEntry.create({
    data: {
      storeId: input.storeId,
      createdByUserId: input.userId,
      entryNumber,
      entryDate,
      description: input.description.trim(),
      reference: input.reference,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      idempotencyKey: input.idempotencyKey,
      status: "POSTED",
      postedAt: new Date(),
      lines: {
        create: lines.map((line) => {
          const accountId = accountMap.get(
            line.accountCode,
          );

          if (!accountId) {
            throw new Error("INVALID_ACCOUNT");
          }

          return {
            accountId,
            description: line.description,
            debit: line.debit,
            credit: line.credit,
          };
        }),
      },
    },
    include: { lines: true },
  });
}
