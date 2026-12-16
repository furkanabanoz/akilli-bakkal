import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { createJournalEntry } from "./journal";
import { calculateReturnCost } from "./stock-valuation";

type ReturnedItem = {
  saleItemId: string;
  quantity: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  costAmount?: Prisma.Decimal | null;
};

type ReturnAccountingInput = {
  storeId: string;
  userId: string;
  saleId: string;
  returnId: string;
  type: "RETURN" | "CANCELLATION";
  total: Prisma.Decimal;
  originalItems: {
    id: string;
    quantity: Prisma.Decimal;
    lineTotal: Prisma.Decimal;
    vatRate: Prisma.Decimal;
    unitCost: Prisma.Decimal | null;
    costAmount?: Prisma.Decimal | null;
  }[];
  previousItems: ReturnedItem[];
  items: ReturnedItem[];
  payments: {
    method: string;
    amount: Prisma.Decimal;
  }[];
};

const PAYMENT_ACCOUNTS: Record<string, string> = {
  CASH: "100",
  CARD: "108",
  CREDIT: "120",
};

export async function postReturnAccounting(
  tx: Prisma.TransactionClient,
  input: ReturnAccountingInput,
) {
  const zero = new Prisma.Decimal(0);

  const round = (value: Prisma.Decimal) =>
    value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const originalJournal = await tx.journalEntry.findUnique({
    where: {
      storeId_idempotencyKey: {
        storeId: input.storeId,
        idempotencyKey: `SALE:${input.saleId}`,
      },
    },
  });

  // Geçmiş satışlar açılış ve veri aktarımında ele alınacak.
  if (!originalJournal) return null;

  if (
    originalJournal.status !== "POSTED" ||
    originalJournal.sourceType !== "SALE" ||
    originalJournal.sourceId !== input.saleId
  ) {
    throw new Error("INVALID_ORIGINAL_JOURNAL");
  }

  const originalMap = new Map(
    input.originalItems.map((item) => [item.id, item]),
  );

  function calculate(items: ReturnedItem[]) {
    let gross = zero;
    let vat = zero;
    let cost = zero;

    const returnedQuantities = new Map<string, Prisma.Decimal>();

    for (const item of items) {
      const original = originalMap.get(item.saleItemId);

      if (!original || original.unitCost === null) {
        throw new Error("RETURN_ACCOUNTING_COST_MISSING");
      }

      gross = gross.plus(item.lineTotal);

      vat = vat.plus(
        item.lineTotal
          .mul(original.vatRate)
          .div(original.vatRate.plus(100)),
      );

      const previousQuantity =
        returnedQuantities.get(item.saleItemId) ?? zero;

      const cumulativeQuantity =
        previousQuantity.plus(item.quantity);

      if (
        !item.quantity.isFinite() ||
        item.quantity.lte(0) ||
        cumulativeQuantity.gt(original.quantity)
      ) {
        throw new Error("INVALID_RETURN_ACCOUNTING_QUANTITY");
      }

      returnedQuantities.set(
        item.saleItemId,
        cumulativeQuantity,
      );

      const itemCost = original.costAmount != null
        ? calculateReturnCost({
            soldQuantity: original.quantity,
            originalCostAmount: original.costAmount,
            previouslyReturnedQuantity: previousQuantity,
            returnQuantity: item.quantity,
          })
        : original.unitCost.mul(item.quantity);

      const recordedCost = item.costAmount;

      if (recordedCost != null) {
        if (
          !recordedCost.isFinite() ||
          recordedCost.lt(0) ||
          recordedCost.decimalPlaces() > 2 ||
          original.costAmount == null ||
          !recordedCost.eq(itemCost)
        ) {
          throw new Error("STOCK_COST_MISMATCH");
        }
      }

      cost = cost.plus(recordedCost ?? itemCost);
    }

    return {
      gross,
      vat: round(vat),
      cost: round(cost),
    };
  }

  for (const item of input.items) {
    const original = originalMap.get(item.saleItemId);

    if (original?.costAmount != null && item.costAmount == null) {
      throw new Error("RETURN_ACCOUNTING_COST_MISSING");
    }
  }

  const before = calculate(input.previousItems);

  const after = calculate([
    ...input.previousItems,
    ...input.items,
  ]);

  const gross = after.gross.minus(before.gross);
  const vat = after.vat.minus(before.vat);
  const cost = after.cost.minus(before.cost);
  const net = gross.minus(vat);

  if (
    !gross.equals(input.total) ||
    vat.lt(0) ||
    cost.lt(0) ||
    net.lt(0)
  ) {
    throw new Error("INVALID_RETURN_ACCOUNTING_TOTAL");
  }

  const lines: {
    accountCode: string;
    description: string;
    debit?: Prisma.Decimal;
    credit?: Prisma.Decimal;
  }[] = [];

  if (net.gt(0)) {
    lines.push({
      accountCode: "610",
      description: "KDV hariç satış iadesi",
      debit: net,
    });
  }

  if (vat.gt(0)) {
    lines.push({
      accountCode: "391",
      description: "İade edilen satış KDV",
      debit: vat,
    });
  }

  let paymentTotal = zero;

  const balances = new Map<string, Prisma.Decimal>();

  for (const payment of input.payments) {
    const accountCode = PAYMENT_ACCOUNTS[payment.method];

    if (
      !accountCode ||
      !payment.amount.isFinite() ||
      payment.amount.lt(0) ||
      payment.amount.decimalPlaces() > 2
    ) {
      throw new Error("INVALID_RETURN_ACCOUNTING_PAYMENT");
    }

    paymentTotal = paymentTotal.plus(payment.amount);

    balances.set(
      accountCode,
      (balances.get(accountCode) ?? zero)
        .plus(payment.amount),
    );
  }

  if (!paymentTotal.equals(gross)) {
    throw new Error("RETURN_ACCOUNTING_PAYMENT_MISMATCH");
  }

  for (const [accountCode, amount] of balances) {
    if (amount.gt(0)) {
      lines.push({
        accountCode,
        description: "Satış ödeme iadesi",
        credit: amount,
      });
    }
  }

  if (cost.gt(0)) {
    lines.push({
      accountCode: "153",
      description: "İade nedeniyle stok girişi",
      debit: cost,
    });

    lines.push({
      accountCode: "621",
      description: "Satış maliyeti iadesi",
      credit: cost,
    });
  }

  if (lines.length === 0) return null;

  return createJournalEntry(tx, {
    storeId: input.storeId,
    userId: input.userId,
    description:
      input.type === "CANCELLATION"
        ? "Otomatik satış iptali muhasebe kaydı"
        : "Otomatik satış iadesi muhasebe kaydı",
    reference: input.saleId,
    sourceType: "SALE_RETURN",
    sourceId: input.returnId,
    idempotencyKey: `SALE_RETURN:${input.returnId}`,
    lines,
  });
}
