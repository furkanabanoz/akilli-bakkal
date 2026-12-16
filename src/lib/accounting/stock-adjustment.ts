import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { ensureDefaultAccountsInTransaction } from "./accounts";
import { createJournalEntry } from "./journal";
import { lockStockValuation } from "./stock-lock";

type StockAdjustmentInput = {
  storeId: string;
  userId: string;
  movementId: string;
};

export async function postStockAdjustmentAccounting(
  tx: Prisma.TransactionClient,
  input: StockAdjustmentInput,
) {
  await lockStockValuation(tx, input.storeId);

  const movement = await tx.stockMovement.findFirst({
    where: {
      id: input.movementId,
      storeId: input.storeId,
      userId: input.userId,
      type: {
        in: ["MANUAL_IN", "MANUAL_OUT", "ADJUSTMENT"],
      },
    },
  });

  if (
    !movement ||
    movement.valueChange === null ||
    movement.valueBefore === null ||
    movement.valueAfter === null
  ) {
    throw new Error("INVALID_STOCK_ADJUSTMENT");
  }

  const change = movement.valueChange;

  if (
    !change.isFinite() ||
    !movement.valueBefore.isFinite() ||
    !movement.valueAfter.isFinite() ||
    movement.valueBefore.lt(0) ||
    movement.valueAfter.lt(0) ||
    change.decimalPlaces() > 2 ||
    !movement.valueBefore.plus(change).eq(movement.valueAfter)
  ) {
    throw new Error("INVALID_STOCK_ADJUSTMENT_VALUE");
  }

  if (
    (change.gt(0) && movement.quantityChange.lte(0)) ||
    (change.lt(0) && movement.quantityChange.gte(0))
  ) {
    throw new Error("INVALID_STOCK_ADJUSTMENT_DIRECTION");
  }

  if (change.isZero()) return null;

  const amount = change.abs();

  const lines: {
    accountCode: string;
    debit?: Prisma.Decimal;
    credit?: Prisma.Decimal;
  }[] = [];

  if (change.gt(0)) {
    if (
      movement.type !== "ADJUSTMENT" ||
      movement.reason !== "COUNT_CORRECTION"
    ) {
      throw new Error("STOCK_OFFSET_ACCOUNT_REQUIRED");
    }

    lines.push(
      { accountCode: "153", debit: amount },
      { accountCode: "397", credit: amount },
    );
  } else {
    let accountCode: string;

    if (movement.reason === "COUNT_CORRECTION") {
      accountCode = "197";
    } else if (
      movement.reason === "DAMAGED" ||
      movement.reason === "EXPIRED" ||
      movement.reason === "WASTE"
    ) {
      accountCode = "689";
    } else {
      throw new Error("STOCK_OFFSET_ACCOUNT_REQUIRED");
    }

    lines.push(
      { accountCode, debit: amount },
      { accountCode: "153", credit: amount },
    );
  }

  await ensureDefaultAccountsInTransaction(tx, input.storeId);

  return createJournalEntry(tx, {
    storeId: input.storeId,
    userId: input.userId,
    description: "Stok degerleme duzeltmesi",
    sourceType: "STOCK_ADJUSTMENT",
    sourceId: movement.id,
    reference: movement.productId,
    idempotencyKey: `STOCK_ADJUSTMENT:${movement.id}`,
    entryDate: movement.createdAt,
    lines,
  });
}
