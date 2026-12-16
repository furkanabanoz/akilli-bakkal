import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { getAccountingStatus } from "./status";
import { createJournalEntry } from "./journal";

export async function reverseOpeningEntry(
  tx: Prisma.TransactionClient,
  input: {
    storeId: string;
    userId: string;
    entryId: string;
    note: string;
  },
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
  });

  if (!owner) {
    throw new Error("OPENING_FORBIDDEN");
  }

  const note = input.note.trim();

  if (note.length < 10 || note.length > 300) {
    throw new Error("REVERSAL_NOTE_REQUIRED");
  }

  const original = await tx.journalEntry.findFirst({
    where: {
      id: input.entryId,
      storeId: input.storeId,
      sourceType: "OPENING_BALANCE",
      status: "POSTED",
      idempotencyKey: {
        startsWith: "OPENING_RECONCILIATION:",
      },
    },
    include: {
      lines: { include: { account: true } },
    },
  });

  if (!original) {
    throw new Error("OPENING_ENTRY_NOT_FOUND");
  }

  if (original.lines.some(line =>
    line.account.storeId !== input.storeId
  )) {
    throw new Error("INVALID_OPENING_ACCOUNT");
  }

  const key = `OPENING_REVERSAL:${original.id}`;

  const existing = await tx.journalEntry.findUnique({
    where: {
      storeId_idempotencyKey: {
        storeId: input.storeId,
        idempotencyKey: key,
      },
    },
  });

  if (existing) {
    throw new Error("OPENING_ALREADY_REVERSED");
  }

  const reversal = await createJournalEntry(tx, {
    storeId: input.storeId,
    userId: input.userId,
    description: `Açılış fişi düzeltmesi #${original.entryNumber}`,
    reference: note,
    sourceType: "OPENING_BALANCE",
    sourceId: original.id,
    idempotencyKey: key,
    lines: original.lines.map(line => ({
      accountCode: line.account.code,
      debit: line.credit,
      credit: line.debit,
    })),
  });

  await tx.auditEvent.create({
    data: {
      storeId: input.storeId,
      actorUserId: input.userId,
      action: "ACCOUNTING_OPENING_REVERSED",
      details: JSON.stringify({
        originalEntryId: original.id,
        reversalEntryId: reversal.id,
        note,
      }),
    },
  });

  return reversal;
}
