import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type Range = { start: Date; end: Date };

export type PosJournalDay = {
  day: string;
  receipts: Prisma.Decimal;
  refunds: Prisma.Decimal;
  otherDebit: Prisma.Decimal;
  otherCredit: Prisma.Decimal;
  activity: number;
};

/**
 * Book-side preview only. Card collection/refund sources are kept separate
 * from unrelated 108 postings (opening, manual transfers, adjustments).
 * Both the account and the entry must belong to the verified store.
 */
export async function loadPosJournalDays(storeId: string, range: Range): Promise<PosJournalDay[]> {
  return prisma.$queryRaw<PosJournalDay[]>`
    SELECT
      to_char(e."entryDate" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS day,
      COALESCE(SUM(l.debit) FILTER (WHERE e."sourceType" IN ('SALE', 'SALE_RETURN', 'CUSTOMER_PAYMENT')), 0) AS receipts,
      COALESCE(SUM(l.credit) FILTER (WHERE e."sourceType" IN ('SALE', 'SALE_RETURN', 'CUSTOMER_PAYMENT')), 0) AS refunds,
      COALESCE(SUM(l.debit) FILTER (WHERE e."sourceType" NOT IN ('SALE', 'SALE_RETURN', 'CUSTOMER_PAYMENT')), 0) AS "otherDebit",
      COALESCE(SUM(l.credit) FILTER (WHERE e."sourceType" NOT IN ('SALE', 'SALE_RETURN', 'CUSTOMER_PAYMENT')), 0) AS "otherCredit",
      COUNT(DISTINCT e.id) FILTER (WHERE e."sourceType" IN ('SALE', 'SALE_RETURN', 'CUSTOMER_PAYMENT'))::int AS activity
    FROM "JournalEntry" e
    JOIN "JournalLine" l ON l."journalEntryId" = e.id
    JOIN "ChartOfAccount" a ON a.id = l."accountId"
    WHERE e."storeId" = ${storeId} AND a."storeId" = ${storeId} AND a.code = '108'
      AND e.status = 'POSTED' AND e."entryDate" >= ${range.start} AND e."entryDate" < ${range.end}
    GROUP BY 1
    ORDER BY 1
  `;
}
