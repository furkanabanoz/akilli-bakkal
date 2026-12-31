import "server-only";

import { prisma } from "@/lib/prisma";
import { PURCHASE_REVIEW_LIMIT, validPurchaseReviewRange } from "@/lib/purchase-review-range";

export type DuplicatePurchaseGroup = {
  supplierId: string;
  supplierName: string;
  invoiceDate: string;
  invoiceNumber: string;
  count: number;
  standalone: number;
  procurement: number;
};

export type DuplicatePurchaseReview = { groups: DuplicatePurchaseGroup[]; hasMore: boolean };

/** Read-only historical review, not a decision to reverse or remove any record. */
export async function loadDuplicatePurchaseReview(storeId: string, from: string, to: string): Promise<DuplicatePurchaseReview> {
  if (!validPurchaseReviewRange(from, to)) throw new Error("INVALID_PURCHASE_REVIEW_RANGE");
  const rows = await prisma.$queryRaw<DuplicatePurchaseGroup[]>`
    SELECT p."supplierId", s.name AS "supplierName",
      to_char(p."invoiceDate"::date, 'YYYY-MM-DD') AS "invoiceDate",
      MIN(p."invoiceNumber") AS "invoiceNumber",
      COUNT(*)::int AS count,
      COUNT(*) FILTER (WHERE r."purchaseId" IS NULL)::int AS standalone,
      COUNT(*) FILTER (WHERE r."purchaseId" IS NOT NULL)::int AS procurement
    FROM "Purchase" p
    JOIN "Supplier" s ON s.id = p."supplierId" AND s."storeId" = p."storeId"
    LEFT JOIN "ProcurementReceipt" r ON r."purchaseId" = p.id
    WHERE p."storeId" = ${storeId}
      AND p."invoiceDate" >= ${from}::date
      AND p."invoiceDate" < ${to}::date + INTERVAL '1 day'
      AND p."invoiceNumber" IS NOT NULL AND btrim(p."invoiceNumber") <> ''
    GROUP BY p."supplierId", s.name, p."invoiceDate"::date, lower(p."invoiceNumber")
    HAVING COUNT(*) > 1 AND COUNT(*) FILTER (WHERE r."purchaseId" IS NULL) > 0
    ORDER BY p."invoiceDate"::date DESC, p."supplierId", lower(p."invoiceNumber")
    LIMIT ${PURCHASE_REVIEW_LIMIT + 1}
  `;
  return { groups: rows.slice(0, PURCHASE_REVIEW_LIMIT), hasMore: rows.length > PURCHASE_REVIEW_LIMIT };
}
