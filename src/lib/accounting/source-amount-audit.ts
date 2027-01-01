import "server-only";

import { Prisma } from "@/generated/prisma/client";

export const SOURCE_AMOUNT_LIMIT = 25;

type SourceKind = "SALE" | "SALE_RETURN" | "PURCHASE" | "EXPENSE";

type AmountFinding = {
  sourceType: SourceKind;
  sourceId: string;
  createdAt: Date;
  sourceAmount: Prisma.Decimal;
  entryNumber: number;
  grossDebit: Prisma.Decimal;
  grossCredit: Prisma.Decimal;
};

type AmountRow = {
  eligible: bigint;
  checked: bigint;
  total: bigint;
} & ({ sourceId: null } | AmountFinding);

export type SourceAmountAudit = {
  available: boolean;
  eligible: number;
  checked: number;
  total: number;
  rows: AmountFinding[];
};

/**
 * Gross source amount, compared to the two monetary sides of the unique,
 * canonical, structurally sound POSTED journal. Sales/returns contain a second
 * cost/stock pair (621/153); summing all journal debits would be incorrect.
 *
 * Uses the same post-activation source boundary as source coverage, except
 * expenses with unknown payment channel are not given a presumed account.
 * Missing/duplicate journals and structurally invalid lines belong to the
 * other audit checks. Noncanonical keys are not proof of our posting path.
 * This check deliberately does not reconstruct per-item VAT/cost or individual
 * payment splits, nor assert that unrelated lines or accounts are correct.
 */
export async function getSourceAmountAudit(
  tx: Prisma.TransactionClient,
  storeId: string,
): Promise<SourceAmountAudit> {
  const store = await tx.store.findUniqueOrThrow({
    where: { id: storeId },
    select: { accountingStatus: true, accountingActivatedAt: true },
  });
  if (store.accountingStatus !== "ACTIVE" || !store.accountingActivatedAt) {
    return { available: false, eligible: 0, checked: 0, total: 0, rows: [] };
  }

  // Both the full counts and the bounded details come from one statement.
  // Keep all joins store-scoped, including the account behind each line:
  // malformed foreign-account references are checked elsewhere and never
  // folded into the current store's gross amounts.
  const rows = await tx.$queryRaw<AmountRow[]>`
    WITH active AS (
      SELECT id, "accountingActivatedAt" AS since
      FROM "Store"
      WHERE id = ${storeId} AND "accountingStatus" = 'ACTIVE'
        AND "accountingActivatedAt" IS NOT NULL
    ), eligible AS (
      SELECT 'SALE'::"JournalSourceType" AS "sourceType", s.id AS "sourceId",
        s."createdAt", s.total AS "sourceAmount",
        ARRAY['100','108','120']::text[] AS "debitCodes",
        ARRAY['600','391']::text[] AS "creditCodes"
      FROM "Sale" s
      JOIN active a ON a.id = s."storeId"
      WHERE s."createdAt" > a.since AND s.total > 0

      UNION ALL

      SELECT 'SALE_RETURN'::"JournalSourceType", r.id, r."createdAt", r.total,
        ARRAY['610','391']::text[], ARRAY['100','108','120']::text[]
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

      SELECT 'PURCHASE'::"JournalSourceType", p.id, p."createdAt", p.total,
        ARRAY['153','191']::text[], ARRAY['320']::text[]
      FROM "Purchase" p
      JOIN active a ON a.id = p."storeId"
      WHERE p."createdAt" > a.since AND p.total > 0
        AND p."netAmount" IS NOT NULL AND p."vatAmount" IS NOT NULL

      UNION ALL

      SELECT 'EXPENSE'::"JournalSourceType", e.id, e."createdAt", e.amount,
        ARRAY['770']::text[],
        ARRAY[CASE e."paymentChannel"
          WHEN 'CASH' THEN '100' WHEN 'CREDIT_CARD' THEN '300.01'
          ELSE '102' END]::text[]
      FROM "Expense" e
      JOIN active a ON a.id = e."storeId"
      WHERE e."createdAt" > a.since AND e.amount > 0
        AND e."paymentChannel" IN ('CASH','BANK_TRANSFER','DEBIT_CARD','CREDIT_CARD')
    ), single_posted AS (
      SELECT e.*, j.id AS "journalId", j."entryNumber"
      FROM eligible e
      JOIN LATERAL (
        SELECT COUNT(*) AS n, MIN(id) AS id
        FROM "JournalEntry"
        WHERE "storeId" = ${storeId} AND "sourceType" = e."sourceType"
          AND "sourceId" = e."sourceId" AND status = 'POSTED'
      ) match ON match.n = 1
      JOIN "JournalEntry" j ON j.id = match.id AND j."storeId" = ${storeId}
      WHERE (
        e."sourceType" <> 'EXPENSE'
        AND j."idempotencyKey" = e."sourceType"::text || ':' || e."sourceId"
      ) OR (
        e."sourceType" = 'EXPENSE'
        AND j."idempotencyKey" ~* '^EXPENSE_REQUEST:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      )
    ), checked AS (
      SELECT e."sourceType", e."sourceId", e."createdAt", e."sourceAmount",
        e."entryNumber", l."grossDebit", l."grossCredit"
      FROM single_posted e
      JOIN LATERAL (
        SELECT COUNT(line.id) AS n,
          COALESCE(SUM(line.debit - line.credit), 0) AS balance,
          COALESCE(BOOL_OR(
            account."storeId" IS DISTINCT FROM ${storeId}
            OR line.debit < 0 OR line.credit < 0
            OR (line.debit = 0) = (line.credit = 0)
          ), false) AS invalid,
          COALESCE(SUM(line.debit) FILTER (WHERE account.code = ANY(e."debitCodes")), 0) AS "grossDebit",
          COALESCE(SUM(line.credit) FILTER (WHERE account.code = ANY(e."creditCodes")), 0) AS "grossCredit"
        FROM "JournalLine" line
        LEFT JOIN "ChartOfAccount" account ON account.id = line."accountId"
        WHERE line."journalEntryId" = e."journalId"
      ) l ON l.n >= 2 AND l.balance = 0 AND NOT l.invalid
    ), findings AS (
      SELECT * FROM checked
      WHERE "sourceAmount" <> "grossDebit" OR "sourceAmount" <> "grossCredit"
    ), stats AS (
      SELECT (SELECT COUNT(*) FROM eligible) AS eligible,
        (SELECT COUNT(*) FROM checked) AS checked,
        (SELECT COUNT(*) FROM findings) AS total
    )
    SELECT stats.*, f.*
    FROM stats LEFT JOIN LATERAL (
      SELECT * FROM findings
      ORDER BY GREATEST(ABS("sourceAmount" - "grossDebit"), ABS("sourceAmount" - "grossCredit")) DESC,
        "createdAt" DESC, "sourceType" ASC, "sourceId" ASC
      LIMIT ${SOURCE_AMOUNT_LIMIT}
    ) f ON TRUE
    ORDER BY GREATEST(ABS(f."sourceAmount" - f."grossDebit"), ABS(f."sourceAmount" - f."grossCredit")) DESC,
      f."createdAt" DESC, f."sourceType" ASC, f."sourceId" ASC
  `;

  return {
    available: true,
    eligible: Number(rows[0]?.eligible ?? 0),
    checked: Number(rows[0]?.checked ?? 0),
    total: Number(rows[0]?.total ?? 0),
    rows: rows.flatMap(row => row.sourceId === null ? [] : [{
      sourceId: row.sourceId,
      sourceType: row.sourceType,
      createdAt: row.createdAt,
      sourceAmount: row.sourceAmount,
      entryNumber: row.entryNumber,
      grossDebit: row.grossDebit,
      grossCredit: row.grossCredit,
    }]),
  };
}
