import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { createJournalEntry } from "./journal";

type SaleAccountingInput = {
  storeId: string;
  userId: string;
  saleId: string;
  entryDate?: Date;
  total: Prisma.Decimal;
  items: {
    lineTotal: Prisma.Decimal;
    vatRate: Prisma.Decimal;
    quantity: Prisma.Decimal;
    unitCost: Prisma.Decimal;
    costAmount?: Prisma.Decimal | null;
  }[];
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

export async function postSaleAccounting(
  tx: Prisma.TransactionClient,
  input: SaleAccountingInput,
) {
  const zero = new Prisma.Decimal(0);

  const lines: {
    accountCode: string;
    description: string;
    debit?: Prisma.Decimal;
    credit?: Prisma.Decimal;
  }[] = [];

  let grossTotal = zero;
  let vatTotal = zero;
  let costTotal = zero;
  let paymentTotal = zero;

  if (input.items.length === 0) {
    throw new Error("ACCOUNTING_EMPTY_SALE");
  }

  for (const item of input.items) {
    if (
      !item.lineTotal.isFinite() ||
      !item.vatRate.isFinite() ||
      !item.quantity.isFinite() ||
      !item.unitCost.isFinite() ||
      item.lineTotal.lt(0) ||
      item.vatRate.lt(0) ||
      item.vatRate.gt(100) ||
      item.quantity.lte(0) ||
      item.unitCost.lt(0)
    ) {
      throw new Error("INVALID_ACCOUNTING_SALE_ITEM");
    }

    const gross = item.lineTotal;

    const vat = gross
      .mul(item.vatRate)
      .div(item.vatRate.plus(100));

    grossTotal = grossTotal.plus(gross);
    vatTotal = vatTotal.plus(vat);

    if (
      item.costAmount != null &&
      (
        !item.costAmount.isFinite() ||
        item.costAmount.lt(0) ||
        item.costAmount.decimalPlaces() > 2
      )
    ) {
      throw new Error("INVALID_ACCOUNTING_SALE_COST");
    }

    const itemCost =
      item.costAmount ?? item.unitCost.mul(item.quantity);

    costTotal = costTotal.plus(itemCost);
  }

  vatTotal = vatTotal.toDecimalPlaces(
    2,
    Prisma.Decimal.ROUND_HALF_UP,
  );

  costTotal = costTotal.toDecimalPlaces(
    2,
    Prisma.Decimal.ROUND_HALF_UP,
  );

  const netRevenue = grossTotal.minus(vatTotal);

  if (!grossTotal.equals(input.total)) {
    throw new Error("ACCOUNTING_SALE_TOTAL_MISMATCH");
  }

  const paymentBalances = new Map<string, Prisma.Decimal>();

  for (const payment of input.payments) {
    const accountCode = PAYMENT_ACCOUNTS[payment.method];

    if (!accountCode) {
      throw new Error("INVALID_ACCOUNTING_PAYMENT_METHOD");
    }

    if (
      !payment.amount.isFinite() ||
      payment.amount.lt(0) ||
      payment.amount.decimalPlaces() > 2
    ) {
      throw new Error("INVALID_ACCOUNTING_PAYMENT_AMOUNT");
    }

    paymentTotal = paymentTotal.plus(payment.amount);

    paymentBalances.set(
      accountCode,
      (paymentBalances.get(accountCode) ?? zero)
        .plus(payment.amount),
    );
  }

  if (!paymentTotal.equals(input.total)) {
    throw new Error("ACCOUNTING_PAYMENT_TOTAL_MISMATCH");
  }

  for (const [accountCode, amount] of paymentBalances) {
    if (amount.gt(0)) {
      lines.push({
        accountCode,
        description: "Satış tahsilatı",
        debit: amount,
      });
    }
  }

  if (netRevenue.gt(0)) {
    lines.push({
      accountCode: "600",
      description: "KDV hariç satış geliri",
      credit: netRevenue,
    });
  }

  if (vatTotal.gt(0)) {
    lines.push({
      accountCode: "391",
      description: "Hesaplanan satış KDV",
      credit: vatTotal,
    });
  }

  if (costTotal.gt(0)) {
    lines.push({
      accountCode: "621",
      description: "Satılan malların maliyeti",
      debit: costTotal,
    });

    lines.push({
      accountCode: "153",
      description: "Satış nedeniyle stok çıkışı",
      credit: costTotal,
    });
  }

  if (lines.length === 0) {
    return null;
  }

  return createJournalEntry(tx, {
    storeId: input.storeId,
    userId: input.userId,
    description: "Otomatik satış muhasebe kaydı",
    reference: input.saleId,
    sourceType: "SALE",
    sourceId: input.saleId,
    idempotencyKey: `SALE:${input.saleId}`,
    entryDate: input.entryDate,
    lines,
  });
}
