import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { lockStockValuation } from "@/lib/accounting/stock-lock";

export async function getAccountingStatus(
  tx: Prisma.TransactionClient,
  storeId: string,
) {
  await lockStockValuation(tx, storeId);

  const store = await tx.store.findUnique({
    where: { id: storeId },
    select: {
      accountingStatus: true,
      accountingActivatedAt: true,
      accountingClosedBefore: true,
    },
  });

  if (!store) {
    throw new Error("ACCOUNTING_STORE_NOT_FOUND");
  }

  return store;
}

export async function requireOperationalAccounting(
  tx: Prisma.TransactionClient,
  storeId: string,
) {
  const store = await getAccountingStatus(tx, storeId);

  if (store.accountingStatus === "PREPARING") {
    throw new Error("ACCOUNTING_TRANSITION_IN_PROGRESS");
  }

  return store;
}

export async function requireActiveAccounting(
  tx: Prisma.TransactionClient,
  storeId: string,
) {
  const store = await getAccountingStatus(tx, storeId);

  if (
    store.accountingStatus !== "ACTIVE" ||
    !store.accountingActivatedAt
  ) {
    throw new Error("ACCOUNTING_NOT_ACTIVE");
  }

  return store;
}
