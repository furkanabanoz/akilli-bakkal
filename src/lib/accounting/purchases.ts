import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { createJournalEntry } from "./journal";
import { ensureDefaultAccountsInTransaction } from "./accounts";

type PurchaseAccountingInput = {
  storeId: string;
  userId: string;
  purchaseId: string;
};

export async function postPurchaseAccounting(
  tx: Prisma.TransactionClient,
  input: PurchaseAccountingInput,
) {
  await ensureDefaultAccountsInTransaction(
    tx, input.storeId,
  );

  const purchase = await tx.purchase.findFirst({
    where: {
      id: input.purchaseId,
      storeId: input.storeId,
    },
    include: {
      items: true,
    },
  });

  if (
    !purchase ||
    purchase.netAmount === null ||
    purchase.vatAmount === null ||
    purchase.items.length === 0
  ) {
    throw new Error("INVALID_PURCHASE_ACCOUNTING");
  }

  const zero = new Prisma.Decimal(0);

  let netAmount = zero;
  let vatAmount = zero;
  let total = zero;

  for (const item of purchase.items) {
    if (
      item.netAmount === null ||
      item.vatAmount === null ||
      item.vatRate === null ||
      item.netAmount.lt(0) ||
      item.vatAmount.lt(0) ||
      !item.netAmount.plus(item.vatAmount).eq(item.lineTotal)
    ) {
      throw new Error("INVALID_PURCHASE_ITEM_ACCOUNTING");
    }

    netAmount = netAmount.plus(item.netAmount);
    vatAmount = vatAmount.plus(item.vatAmount);
    total = total.plus(item.lineTotal);
  }

  if (
    !netAmount.eq(purchase.netAmount) ||
    !vatAmount.eq(purchase.vatAmount) ||
    !total.eq(purchase.total) ||
    !netAmount.plus(vatAmount).eq(total) ||
    total.lte(0)
  ) {
    throw new Error("PURCHASE_ACCOUNTING_MISMATCH");
  }

  const lines: {
    accountCode: string;
    debit?: Prisma.Decimal;
    credit?: Prisma.Decimal;
  }[] = [];

  if (netAmount.gt(0)) {
    lines.push({
      accountCode: "153",
      debit: netAmount,
    });
  }

  if (vatAmount.gt(0)) {
    lines.push({
      accountCode: "191",
      debit: vatAmount,
    });
  }

  lines.push({
    accountCode: "320",
    credit: total,
  });

  return createJournalEntry(tx, {
    storeId: input.storeId,
    userId: input.userId,
    description: "Mal alış faturası",
    sourceType: "PURCHASE",
    sourceId: purchase.id,
    reference: purchase.invoiceNumber ?? purchase.id,
    idempotencyKey: `PURCHASE:${purchase.id}`,
    entryDate: purchase.invoiceDate ?? purchase.createdAt,
    lines,
  });
}
