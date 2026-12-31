import "server-only";

import { Prisma } from "@/generated/prisma/client";

export const SOURCE_COVERAGE_LIMIT = 25;

type SourceKind = "SALE" | "SALE_RETURN" | "PURCHASE" | "EXPENSE";
type SourceRow = {
  sourceType: SourceKind;
  sourceId: string;
  createdAt: Date;
  amount: Prisma.Decimal;
  postedCount: bigint;
  total: bigint;
};

export type SourceCoverage = {
  available: boolean;
  activatedAt: Date | null;
  total: number;
  rows: (Pick<SourceRow, "sourceType" | "sourceId" | "createdAt" | "amount"> & { postedCount: number })[];
};

/**
 * Conservative source-to-journal coverage, not full event/amount reconciliation.
 * Call inside the existing store-scoped, repeatable-read audit transaction.
 *
 * Only positive-amount records created strictly after activation are checked:
 * - postSaleAccounting posts positive sales, even if later voided or returned.
 * - createPurchase requires complete tax details in ACTIVE accounting and
 *   postPurchaseAccounting posts these invoices. Invoice dates are not the
 *   activation boundary: an invoice may have been recorded with a prior date.
 * - recordExpense posts positive expenses, including bank/card payments.
 * - postReturnAccounting intentionally skips historical sales with no original
 *   journal; require its canonical, POSTED same-store sale journal.
 *
 * Do not use today's accountingClosedBefore as a lower bound: the period
 * may have closed after the source event legitimately posted. Equal-timestamp
 * activation edges and zero-value records are intentionally not asserted.
 */
export async function getSourceCoverage(tx: Prisma.TransactionClient, storeId: string): Promise<SourceCoverage> {
  const store = await tx.store.findUniqueOrThrow({
    where: { id: storeId },
    select: { accountingStatus: true, accountingActivatedAt: true },
  });
  if (store.accountingStatus !== "ACTIVE" || !store.accountingActivatedAt) {
    return { available: false, activatedAt: null, total: 0, rows: [] };
  }

  const rows = await tx.$queryRaw<SourceRow[]>`
    WITH active AS (
      SELECT id, "accountingActivatedAt" AS since
      FROM "Store"
      WHERE id = ${storeId} AND "accountingStatus" = 'ACTIVE'
        AND "accountingActivatedAt" IS NOT NULL
    ), eligible AS (
      SELECT 'SALE'::"JournalSourceType" AS "sourceType", s.id AS "sourceId",
        s."createdAt", s.total AS amount
      FROM "Sale" s
      JOIN active a ON a.id = s."storeId"
      WHERE s."createdAt" > a.since AND s.total > 0

      UNION ALL

      SELECT 'SALE_RETURN'::"JournalSourceType", r.id, r."createdAt", r.total
      FROM "SaleReturn" r
      JOIN active a ON a.id = r."storeId"
      JOIN "Sale" s ON s.id = r."saleId" AND s."storeId" = r."storeId"
      WHERE r."createdAt" > a.since AND r.total > 0
        AND EXISTS (
          SELECT 1 FROM "JournalEntry" original
          WHERE original."storeId" = a.id
            AND original."idempotencyKey" = 'SALE:' || s.id
            AND original."sourceType" = 'SALE' AND original."sourceId" = s.id
            AND original.status = 'POSTED'
        )

      UNION ALL

      SELECT 'PURCHASE'::"JournalSourceType", p.id, p."createdAt", p.total
      FROM "Purchase" p
      JOIN active a ON a.id = p."storeId"
      WHERE p."createdAt" > a.since AND p.total > 0
        AND p."netAmount" IS NOT NULL AND p."vatAmount" IS NOT NULL

      UNION ALL

      SELECT 'EXPENSE'::"JournalSourceType", e.id, e."createdAt", e.amount
      FROM "Expense" e
      JOIN active a ON a.id = e."storeId"
      WHERE e."createdAt" > a.since AND e.amount > 0
    ), counts AS (
      SELECT e.*, (
        SELECT COUNT(*) FROM "JournalEntry" j
        WHERE j."storeId" = ${storeId} AND j."sourceType" = e."sourceType"
          AND j."sourceId" = e."sourceId" AND j.status = 'POSTED'
      ) AS "postedCount"
      FROM eligible e
    )
    SELECT *, COUNT(*) OVER () AS total
    FROM counts
    WHERE "postedCount" <> 1
    ORDER BY "createdAt" DESC, "sourceType" ASC, "sourceId" ASC
    LIMIT ${SOURCE_COVERAGE_LIMIT}
  `;

  return {
    available: true,
    activatedAt: store.accountingActivatedAt,
    total: Number(rows[0]?.total ?? 0),
    rows: rows.map(row => ({
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      createdAt: row.createdAt,
      amount: row.amount,
      postedCount: Number(row.postedCount),
    })),
  };
}
