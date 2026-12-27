import "server-only";
import { Prisma } from "@/generated/prisma/client";

/** Read-only control, called with the store accounting lock held. Counts
 * exceptions individually rather than letting over- and understatements net out.
 * Price differences remain disabled until a documented policy is approved. */
export async function getProductCreditReconciliation(tx: Prisma.TransactionClient, storeId: string) {
  const [row] = await tx.$queryRaw<{ invalidLines: bigint; invalidCustomers: bigint; invalidSettlements: bigint }[]>`
    WITH credit_lines AS (
      SELECT l.*, i."saleId", i.quantity AS "soldQuantity", i."lineTotal" AS "soldAmount",
             s."storeId" AS "saleStore", s."customerId" AS "saleCustomer",
             s."paymentMethod" AS "saleMethod", p."storeId" AS "productStore",
             c."storeId" AS "customerStore"
      FROM "ProductCreditLine" l
      JOIN "SaleItem" i ON i.id = l."saleItemId"
      JOIN "Sale" s ON s.id = i."saleId"
      JOIN "Product" p ON p.id = i."productId"
      JOIN "Customer" c ON c.id = l."customerId"
      WHERE l."storeId" = ${storeId}
    ),
    paid AS (
      SELECT l.id, SUM(sl.quantity) FILTER (WHERE x.id IS NULL) AS quantity, SUM(sl."originalAmount") FILTER (WHERE x.id IS NULL) AS amount,
        BOOL_OR(s."storeId" <> l."storeId" OR s."customerId" <> l."customerId") AS bad
      FROM credit_lines l
      JOIN "ProductCreditSettlementLine" sl ON sl."creditLineId" = l.id
      JOIN "ProductCreditSettlement" s ON s.id = sl."settlementId"
      LEFT JOIN "CustomerLedgerEntry" x ON x."productCreditReversalOfId" = s.id
      GROUP BY l.id
    ),
    returned AS (
      SELECT l.id, SUM(ri.quantity) AS quantity, SUM(ri."lineTotal") AS amount,
        BOOL_OR(r."storeId" <> l."storeId" OR r."saleId" <> l."saleId" OR r.method <> 'CREDIT') AS bad
      FROM credit_lines l
      JOIN "SaleReturnItem" ri ON ri."saleItemId" = l."saleItemId"
      JOIN "SaleReturn" r ON r.id = ri."returnId"
      GROUP BY l.id
    ),
    reserved AS (
      SELECT "customerId", SUM("remainingOriginalAmount") AS amount,
        BOOL_OR("remainingQuantity" > 0) AS open
      FROM credit_lines GROUP BY "customerId"
    ),
    settlements AS (
      SELECT s.* FROM "ProductCreditSettlement" s WHERE s."storeId" = ${storeId}
    ),
    sums AS (
      SELECT s.id, COUNT(sl.id) AS count, SUM(sl."originalAmount") AS original,
        SUM(sl."collectedAmount") AS collected,
        BOOL_OR(l."storeId" <> s."storeId" OR l."customerId" <> s."customerId" OR sl."originalAmount" <> sl."collectedAmount") AS bad
      FROM settlements s
      LEFT JOIN "ProductCreditSettlementLine" sl ON sl."settlementId" = s.id
      LEFT JOIN "ProductCreditLine" l ON l.id = sl."creditLineId"
      GROUP BY s.id
    )
    SELECT
      (SELECT COUNT(*) FROM credit_lines l
       LEFT JOIN paid p ON p.id = l.id LEFT JOIN returned r ON r.id = l.id
       WHERE l."saleStore" <> l."storeId" OR l."productStore" <> l."storeId" OR l."customerStore" <> l."storeId"
          OR l."saleCustomer" IS DISTINCT FROM l."customerId" OR l."saleMethod" <> 'CREDIT'
          OR l."originalQuantity" <> l."soldQuantity" OR l."originalAmount" <> l."soldAmount"
          OR l."remainingQuantity" <> l."originalQuantity" - COALESCE(p.quantity,0) - COALESCE(r.quantity,0)
          OR l."remainingOriginalAmount" <> l."originalAmount" - COALESCE(p.amount,0) - COALESCE(r.amount,0)
          OR COALESCE(p.bad,false) OR COALESCE(r.bad,false)) AS "invalidLines",
      (SELECT COUNT(*) FROM reserved r JOIN "Customer" c ON c.id = r."customerId"
       WHERE c."storeId" <> ${storeId} OR (r.open AND (c.balance < r.amount OR NOT c.active OR NOT c."productCreditEnabled"))) AS "invalidCustomers",
      (SELECT COUNT(*) FROM settlements s
       JOIN sums u ON u.id = s.id
       LEFT JOIN "CustomerLedgerEntry" e ON e."productCreditSettlementId" = s.id
       LEFT JOIN "CashMovement" m ON m."customerLedgerEntryId" = e.id
       LEFT JOIN "CustomerLedgerEntry" x ON x."productCreditReversalOfId" = s.id
       LEFT JOIN "CashMovement" xm ON xm."customerLedgerEntryId" = x.id
       WHERE u.count = 0 OR u.original IS DISTINCT FROM s."originalAmount" OR u.collected IS DISTINCT FROM s."collectedAmount"
          OR COALESCE(u.bad,false) OR s."originalAmount" <> s."collectedAmount"
          OR e.id IS NULL OR e."storeId" <> s."storeId" OR e."customerId" <> s."customerId"
          OR e.type <> 'PAYMENT' OR e.amount <> -s."originalAmount" OR e.method IS DISTINCT FROM s.method
          OR m.id IS NULL OR m."storeId" <> s."storeId" OR m.type <> 'CUSTOMER_PAYMENT'
          OR m.amount <> s."collectedAmount" OR m.method IS DISTINCT FROM s.method
          OR (SELECT COUNT(*) FROM "JournalEntry" j WHERE j."storeId" = s."storeId" AND j."sourceType" = 'CUSTOMER_PAYMENT' AND j."sourceId" = e.id AND j.status = 'POSTED') <> 1
          OR NOT EXISTS (
            SELECT 1 FROM "JournalEntry" j JOIN "JournalLine" jl ON jl."journalEntryId" = j.id
            JOIN "ChartOfAccount" a ON a.id = jl."accountId"
            WHERE j."storeId" = s."storeId" AND j."sourceType" = 'CUSTOMER_PAYMENT' AND j."sourceId" = e.id AND j.status = 'POSTED'
              AND a."storeId" = s."storeId"
            GROUP BY j.id
            HAVING COUNT(*) = 2 AND SUM(jl.debit) = s."collectedAmount" AND SUM(jl.credit) = s."originalAmount"
              AND SUM(CASE WHEN a.code = CASE WHEN s.method = 'CASH' THEN '100' ELSE '108' END THEN jl.debit ELSE 0 END) = s."collectedAmount"
              AND SUM(CASE WHEN a.code = '120' THEN jl.credit ELSE 0 END) = s."originalAmount"
          )
          OR (x.id IS NOT NULL AND (
            s.method <> 'CASH' OR s."adjustmentDocumentReference" IS NOT NULL
            OR x."storeId" <> s."storeId" OR x."customerId" <> s."customerId" OR x.type <> 'PAYMENT'
            OR x.amount <> s."originalAmount" OR x.method IS DISTINCT FROM s.method
            OR x."productCreditSettlementId" IS NOT NULL OR x."saleId" IS NOT NULL OR x."saleReturnId" IS NOT NULL
            OR x."idempotencyKey" IS NULL OR x."requestFingerprint" IS NULL
            OR xm.id IS NULL OR xm."storeId" <> s."storeId" OR xm.type <> 'CUSTOMER_PAYMENT'
            OR xm.amount <> -s."collectedAmount" OR xm.method IS DISTINCT FROM s.method
            OR (SELECT COUNT(*) FROM "JournalEntry" j WHERE j."storeId" = s."storeId" AND j."sourceType" = 'CUSTOMER_PAYMENT' AND j."sourceId" = x.id AND j.status = 'POSTED') <> 1
            OR NOT EXISTS (
              SELECT 1 FROM "JournalEntry" j JOIN "JournalLine" jl ON jl."journalEntryId" = j.id
              JOIN "ChartOfAccount" a ON a.id = jl."accountId"
              WHERE j."storeId" = s."storeId" AND j."sourceType" = 'CUSTOMER_PAYMENT' AND j."sourceId" = x.id AND j.status = 'POSTED'
                AND a."storeId" = s."storeId"
              GROUP BY j.id
              HAVING COUNT(*) = 2 AND SUM(jl.debit) = s."originalAmount" AND SUM(jl.credit) = s."collectedAmount"
                AND SUM(CASE WHEN a.code = '120' THEN jl.debit ELSE 0 END) = s."originalAmount"
                AND SUM(CASE WHEN a.code = '100' THEN jl.credit ELSE 0 END) = s."collectedAmount"
            )
          ))) AS "invalidSettlements"
  `;
  return { invalidLines: Number(row?.invalidLines ?? 0), invalidCustomers: Number(row?.invalidCustomers ?? 0), invalidSettlements: Number(row?.invalidSettlements ?? 0) };
}
