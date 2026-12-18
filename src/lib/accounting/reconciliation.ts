import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { lockStockValuation } from "./stock-lock";

export async function getAccountingReconciliation(
  tx: Prisma.TransactionClient,
  storeId: string,
) {
  await lockStockValuation(tx, storeId);

  const zero = new Prisma.Decimal(0);

  const inventory = await tx.inventory.aggregate({
    where: { storeId },
    _sum: { inventoryValue: true },
  });

  const unvaluedStockCount = await tx.inventory.count({
    where: {
      storeId,
      OR: [
        { inventoryValue: null },
        { averageCost: null },
      ],
    },
  });

  const integrity = await tx.$queryRaw<{
    missingCount: bigint;
    invalidCount: bigint;
  }[]>`
    SELECT
      (
        SELECT COUNT(*)
        FROM "Product" p
        LEFT JOIN "Inventory" i
          ON i."productId" = p.id
          AND i."storeId" = p."storeId"
        WHERE p."storeId" = ${storeId}
          AND i.id IS NULL
      ) AS "missingCount",
      (
        SELECT COUNT(*)
        FROM "Inventory" i
        LEFT JOIN "Product" p ON p.id = i."productId"
        WHERE i."storeId" = ${storeId}
          AND (
            p.id IS NULL
            OR p."storeId" <> i."storeId"
            OR i.quantity < 0
            OR i."inventoryValue" < 0
            OR i."averageCost" < 0
            OR (
              (i."inventoryValue" IS NULL)
              <> (i."averageCost" IS NULL)
            )
            OR (
              i.quantity = 0
              AND (
                i."inventoryValue" <> 0
                OR i."averageCost" <> 0
              )
            )
            OR (
              i.quantity > 0
              AND i."inventoryValue" IS NOT NULL
              AND i."averageCost" IS NOT NULL
              AND i."averageCost" <>
                ROUND(i."inventoryValue" / NULLIF(i.quantity, 0), 6)
            )
          )
      ) AS "invalidCount"
  `;

  const missingInventoryCount = Number(
    integrity[0]?.missingCount ?? 0
  );

  const invalidInventoryCount = Number(
    integrity[0]?.invalidCount ?? 0
  );

  const customers = await tx.customer.aggregate({
    where: { storeId },
    _sum: { balance: true },
  });

  const suppliers = await tx.supplier.aggregate({
    where: { storeId },
    _sum: { balance: true },
  });

  const accounts = await tx.chartOfAccount.findMany({
    where: {
      storeId,
      code: { in: ["100", "102", "108", "120", "153", "320"] },
    },
    select: { id: true, code: true },
  });

  const totals = await tx.journalLine.groupBy({
    by: ["accountId"],
    where: {
      account: { storeId },
      journalEntry: {
        storeId,
        status: "POSTED",
      },
    },
    _sum: {
      debit: true,
      credit: true,
    },
  });

  const journalDifference = totals.reduce(
    (sum, row) => sum
      .plus(row._sum.debit ?? zero)
      .minus(row._sum.credit ?? zero),
    zero,
  );
  const [journalIntegrity] = await tx.$queryRaw<{ invalidCount: bigint }[]>`
    SELECT COUNT(*) AS "invalidCount"
    FROM (
      SELECT entry.id
      FROM "JournalEntry" entry
      LEFT JOIN "JournalLine" line ON line."journalEntryId" = entry.id
      LEFT JOIN "ChartOfAccount" account ON account.id = line."accountId"
      WHERE entry."storeId" = ${storeId} AND entry.status = 'POSTED'
      GROUP BY entry.id
      HAVING COUNT(line.id) < 2
        OR COALESCE(SUM(line.debit - line.credit), 0) <> 0
        OR BOOL_OR(account."storeId" IS DISTINCT FROM entry."storeId")
    ) invalid
  `;

  const balances = new Map<string, Prisma.Decimal>();

  for (const account of accounts) {
    const total = totals.find(
      row => row.accountId === account.id,
    );

    balances.set(
      account.code,
      (total?._sum.debit ?? zero)
        .minus(total?._sum.credit ?? zero),
    );
  }

  const balance = (code: string) =>
    balances.get(code) ?? zero;

  const stockValue = inventory._sum.inventoryValue ?? zero;
  const customerBalance = customers._sum.balance ?? zero;
  const supplierBalance = suppliers._sum.balance ?? zero;

  const openCashSessions = await tx.cashSession.count({
    where: { storeId, closedAt: null },
  });

  return {
    missingInventoryCount,
    invalidInventoryCount,
    journalDifference,
    invalidJournalCount: Number(journalIntegrity?.invalidCount ?? 0),
    unvaluedStockCount,
    openCashSessions,

    stock: {
      actual: stockValue,
      accounting: balance("153"),
      difference: stockValue.minus(balance("153")),
    },

    customers: {
      actual: customerBalance,
      accounting: balance("120"),
      difference: customerBalance.minus(balance("120")),
    },

    suppliers: {
      actual: supplierBalance,
      accounting: balance("320").negated(),
      difference: supplierBalance.plus(balance("320")),
    },

    cash: balance("100"),
    bank: balance("102"),
    pos: balance("108"),
  };
}
