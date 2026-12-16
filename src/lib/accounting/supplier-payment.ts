import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type {
  SupplierPaymentChannel,
} from "@/generated/prisma/client";

import { createJournalEntry } from "./journal";
import { ensureDefaultAccountsInTransaction } from "./accounts";

const PAYMENT_ACCOUNTS: Record<
  SupplierPaymentChannel,
  string
> = {
  CASH: "100",
  BANK_TRANSFER: "102",
  DEBIT_CARD: "102",
  CREDIT_CARD: "300.01",
};

type SupplierPaymentInput = {
  storeId: string;
  userId: string;
  ledgerEntryId: string;
  supplierId: string;
  amount: Prisma.Decimal;
  channel: SupplierPaymentChannel;
  entryDate?: Date;
};

export async function postSupplierPaymentAccounting(
  tx: Prisma.TransactionClient,
  input: SupplierPaymentInput,
) {
  const accountCode = PAYMENT_ACCOUNTS[input.channel];

  if (
    !accountCode ||
    !input.amount.isFinite() ||
    input.amount.lte(0) ||
    input.amount.decimalPlaces() > 2 ||
    input.amount.gt("9999999999.99")
  ) {
    throw new Error("INVALID_SUPPLIER_PAYMENT");
  }

  await ensureDefaultAccountsInTransaction(
    tx, input.storeId,
  );

  const entry = await tx.supplierLedgerEntry.findFirst({
    where: {
      id: input.ledgerEntryId,
      storeId: input.storeId,
      supplierId: input.supplierId,
      type: "PAYMENT",
      paymentChannel: input.channel,
    },
  });

  if (
    !entry ||
    !entry.amount.eq(input.amount.negated())
  ) {
    throw new Error("SUPPLIER_PAYMENT_MISMATCH");
  }

  return createJournalEntry(tx, {
    storeId: input.storeId,
    userId: input.userId,
    description: "Tedarikçi borç ödemesi",
    sourceType: "SUPPLIER_PAYMENT",
    sourceId: entry.id,
    reference: input.supplierId,
    idempotencyKey: `SUPPLIER_PAYMENT:${entry.id}`,
    entryDate: input.entryDate ?? entry.createdAt,
    lines: [
      {
        accountCode: "320",
        debit: input.amount,
      },
      {
        accountCode,
        credit: input.amount,
      },
    ],
  });
}
