import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { lockStockValuation } from "./stock-lock";
import { getProductCreditReconciliation } from "@/lib/product-credit/reconciliation";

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
      code: { in: ["100", "102", "108", "120", "127", "153", "159", "320", "329", "340"] },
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

  const positionTotals = await tx.$queryRaw<{ code: string; amount: Prisma.Decimal }[]>`
    SELECT CASE WHEN p."customerId" IS NOT NULL
      THEN CASE WHEN p.kind = 'ORDER_ADVANCE' THEN '340' ELSE '329' END
      ELSE CASE WHEN p.kind = 'ORDER_ADVANCE' THEN '159' ELSE '127' END END AS code,
      SUM(CASE WHEN e.kind = 'OPEN' THEN e.amount ELSE -e.amount END) AS amount
    FROM "PartyPosition" p JOIN "PartyPositionEvent" e ON e."positionId" = p.id
    WHERE p."storeId" = ${storeId} AND e.kind <> 'REVERSE'
      AND NOT EXISTS (SELECT 1 FROM "PartyPositionEvent" r WHERE r."reversalOf" = e.id)
    GROUP BY 1
  `;
  const positionControls = ["127", "159", "329", "340"].map(code => {
    const actual = positionTotals.find(row => row.code === code)?.amount ?? zero;
    const accounting = code === "329" || code === "340" ? balance(code).negated() : balance(code);
    return { code, actual, accounting, difference: actual.minus(accounting) };
  });

  const stockValue = inventory._sum.inventoryValue ?? zero;
  const customerBalance = customers._sum.balance ?? zero;
  const supplierBalance = suppliers._sum.balance ?? zero;

  const openCashSessions = await tx.cashSession.count({
    where: { storeId, closedAt: null },
  });

  const productCredit = await getProductCreditReconciliation(tx, storeId);

  return {
    productCredit,
    missingInventoryCount,
    invalidInventoryCount,
    journalDifference,
    invalidJournalCount: Number(journalIntegrity?.invalidCount ?? 0),
    unvaluedStockCount,
    openCashSessions,
    positionControls,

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
