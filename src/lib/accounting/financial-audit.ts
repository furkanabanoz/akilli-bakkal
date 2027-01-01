import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getSourceCoverage } from "./source-coverage";
import { getSourceAmountAudit } from "./source-amount-audit";

export const AUDIT_PREVIEW_LIMIT = 25;

type Counted = { total: bigint };
type PartyFinding = Counted & {
  id: string;
  name: string;
  active: boolean;
  cardBalance: Prisma.Decimal;
  movementBalance: Prisma.Decimal;
  difference: Prisma.Decimal;
};
type CashFinding = Counted & {
  id: string;
  closedAt: Date;
  calculated: Prisma.Decimal;
  expected: Prisma.Decimal | null;
  counted: Prisma.Decimal | null;
  difference: Prisma.Decimal | null;
};
type JournalFinding = Counted & {
  entryNumber: number;
  entryDate: Date;
  lineCount: bigint;
  difference: Prisma.Decimal;
  invalidLine: boolean;
  invalidAccount: boolean;
};
type ScopeCounts = {
  customerEntries: bigint;
  supplierEntries: bigint;
  cashMovements: bigint;
};

function preview<T extends Counted>(rows: T[]) {
  return { rows, total: Number(rows[0]?.total ?? 0) };
}

// Aggregate the signed movements per card, not across the entire store. Offsetting
// differences between two cards must not cancel each other. Never select a
// foreign party's name or attach its ledger to the current store's card.
function partyFindings(tx: Prisma.TransactionClient, storeId: string, party: "customer" | "supplier") {
  const table = party === "customer" ? Prisma.sql`"Customer"` : Prisma.sql`"Supplier"`;
  const ledger = party === "customer" ? Prisma.sql`"CustomerLedgerEntry"` : Prisma.sql`"SupplierLedgerEntry"`;
  const key = party === "customer" ? Prisma.sql`"customerId"` : Prisma.sql`"supplierId"`;

  return tx.$queryRaw<PartyFinding[]>`
    WITH totals AS (
      SELECT ${key} AS "partyId", SUM(amount) AS amount
      FROM ${ledger}
      WHERE "storeId" = ${storeId}
      GROUP BY ${key}
    ), findings AS (
      SELECT p.id, p.name, p.active, p.balance AS "cardBalance",
        COALESCE(t.amount, 0) AS "movementBalance",
        p.balance - COALESCE(t.amount, 0) AS difference
      FROM ${table} p
      LEFT JOIN totals t ON t."partyId" = p.id
      WHERE p."storeId" = ${storeId}
        AND p.balance <> COALESCE(t.amount, 0)
    )
    SELECT *, COUNT(*) OVER () AS total FROM findings
    ORDER BY ABS(difference) DESC, id ASC
    LIMIT ${AUDIT_PREVIEW_LIMIT}
  `;
}

export async function getFinancialAudit(tx: Prisma.TransactionClient, storeId: string) {
  const customers = await partyFindings(tx, storeId, "customer");
  const suppliers = await partyFindings(tx, storeId, "supplier");

  // Same cash-only signed amount formula as cash/actions.ts closeCashSession.
  // An approved, accurately recorded count difference is not a structural error.
  const cash = await tx.$queryRaw<CashFinding[]>`
    WITH totals AS (
      SELECT "cashSessionId", SUM(amount) AS amount
      FROM "CashMovement"
      WHERE "storeId" = ${storeId} AND method = 'CASH'
      GROUP BY "cashSessionId"
    ), findings AS (
      SELECT s.id, s."closedAt",
        s."openingAmount" + COALESCE(t.amount, 0) AS calculated,
        s."expectedAmount" AS expected, s."countedAmount" AS counted, s.difference
      FROM "CashSession" s
      LEFT JOIN totals t ON t."cashSessionId" = s.id
      WHERE s."storeId" = ${storeId} AND s."closedAt" IS NOT NULL
    )
    SELECT *, COUNT(*) OVER () AS total FROM findings
    WHERE expected IS DISTINCT FROM calculated OR counted IS NULL
      OR difference IS DISTINCT FROM (counted - calculated)
    ORDER BY "closedAt" DESC, id ASC
    LIMIT ${AUDIT_PREVIEW_LIMIT}
  `;

  // Per-entry balance matters even when the total debits/credits agree.
  // Account details never leave this query, including corrupt cross-store refs.
  const journals = await tx.$queryRaw<JournalFinding[]>`
    WITH checks AS (
      SELECT e."entryNumber", e."entryDate",
        COUNT(l.id) AS "lineCount",
        COALESCE(SUM(l.debit - l.credit), 0) AS difference,
        COALESCE(BOOL_OR(l.debit < 0 OR l.credit < 0 OR
          (l.debit = 0) = (l.credit = 0)), false) AS "invalidLine",
        COALESCE(BOOL_OR(l.id IS NOT NULL AND
          a."storeId" IS DISTINCT FROM e."storeId"), false) AS "invalidAccount"
      FROM "JournalEntry" e
      LEFT JOIN "JournalLine" l ON l."journalEntryId" = e.id
      LEFT JOIN "ChartOfAccount" a ON a.id = l."accountId"
      WHERE e."storeId" = ${storeId} AND e.status = 'POSTED'
      GROUP BY e.id
    )
    SELECT *, COUNT(*) OVER () AS total FROM checks
    WHERE "lineCount" < 2 OR difference <> 0 OR "invalidLine" OR "invalidAccount"
    ORDER BY "entryNumber" DESC
    LIMIT ${AUDIT_PREVIEW_LIMIT}
  `;

  // Counts of malformed references owned by this store, without disclosing
  // the other store's identifiers, card names, amounts or cash sessions.
  const [scope] = await tx.$queryRaw<ScopeCounts[]>`
    SELECT
      (SELECT COUNT(*) FROM "CustomerLedgerEntry" l
        LEFT JOIN "Customer" p ON p.id = l."customerId"
        WHERE l."storeId" = ${storeId} AND p."storeId" IS DISTINCT FROM l."storeId") AS "customerEntries",
      (SELECT COUNT(*) FROM "SupplierLedgerEntry" l
        LEFT JOIN "Supplier" p ON p.id = l."supplierId"
        WHERE l."storeId" = ${storeId} AND p."storeId" IS DISTINCT FROM l."storeId") AS "supplierEntries",
      (SELECT COUNT(*) FROM "CashMovement" l
        LEFT JOIN "CashSession" s ON s.id = l."cashSessionId"
        WHERE l."storeId" = ${storeId} AND s."storeId" IS DISTINCT FROM l."storeId") AS "cashMovements"
  `;

  return {
    customers: preview(customers),
    suppliers: preview(suppliers),
    cash: preview(cash),
    journals: preview(journals),
    sources: await getSourceCoverage(tx, storeId),
    sourceAmounts: await getSourceAmountAudit(tx, storeId),
    scope: {
      customerEntries: Number(scope.customerEntries),
      supplierEntries: Number(scope.supplierEntries),
      cashMovements: Number(scope.cashMovements),
    },
  };
}

export type FinancialAudit = Awaited<ReturnType<typeof getFinancialAudit>>;

// Explicit, opt-in report. All checks see the same committed DB snapshot and
// take no stock/cash write locks; a failed scan is not a zero-findings scan.
export async function loadFinancialAudit(storeId: string) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return getFinancialAudit(tx, storeId);
  }, { isolationLevel: "RepeatableRead", timeout: 15_000 });
}
