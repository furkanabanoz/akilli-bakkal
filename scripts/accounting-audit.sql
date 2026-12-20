-- Historical exceptions are review candidates, not instructions to repost.
WITH posted AS (
  SELECT * FROM "JournalEntry" WHERE status = 'POSTED'
), journal AS (
  SELECT p.id, p."storeId", COUNT(l.id) AS lines,
    COALESCE(SUM(l.debit - l.credit), 0) AS difference,
    BOOL_OR(a."storeId" IS DISTINCT FROM p."storeId") AS foreign_account
  FROM posted p
  LEFT JOIN "JournalLine" l ON l."journalEntryId" = p.id
  LEFT JOIN "ChartOfAccount" a ON a.id = l."accountId"
  GROUP BY p.id, p."storeId"
), account AS (
  SELECT p."storeId", a.code, SUM(l.debit-l.credit) AS balance
  FROM posted p JOIN "JournalLine" l ON l."journalEntryId" = p.id
  JOIN "ChartOfAccount" a ON a.id = l."accountId" AND a."storeId" = p."storeId"
  GROUP BY p."storeId", a.code
), sources AS (
  SELECT "storeId", 'SALE' AS kind, id, "createdAt" FROM "Sale"
  UNION ALL SELECT "storeId", 'SALE_RETURN', id, "createdAt" FROM "SaleReturn"
  UNION ALL SELECT "storeId", 'PURCHASE', id, "createdAt" FROM "Purchase"
), source_counts AS (
  SELECT "storeId", "sourceType"::text AS kind, "sourceId", COUNT(*) AS entries
  FROM posted WHERE "sourceId" IS NOT NULL GROUP BY 1, 2, 3
), sale_components AS (
  SELECT s.id, s."storeId",
    ROUND(SUM(i."lineTotal" * i."vatRate" / (100 + i."vatRate")), 2) AS vat,
    ROUND(SUM(COALESCE(i."costAmount", i."unitCost" * i.quantity)), 2) AS cost,
    COUNT(*) FILTER (WHERE i."unitCost" IS NULL AND i."costAmount" IS NULL) AS unknown_cost
  FROM "Sale" s JOIN "SaleItem" i ON i."saleId" = s.id GROUP BY s.id
), sale_postings AS (
  SELECT p."storeId", p."sourceId",
    COALESCE(SUM(l.credit-l.debit) FILTER (WHERE a.code = '391'),0) AS vat,
    COALESCE(SUM(l.debit-l.credit) FILTER (WHERE a.code = '621'),0) AS cost
  FROM posted p JOIN "JournalLine" l ON l."journalEntryId" = p.id
  JOIN "ChartOfAccount" a ON a.id = l."accountId" AND a."storeId" = p."storeId"
  WHERE p."sourceType" = 'SALE' GROUP BY p."storeId", p."sourceId"
), coverage AS (
  SELECT s.kind, COUNT(*) FILTER (WHERE c.entries IS NULL) AS missing,
    COUNT(*) FILTER (WHERE c.entries IS NULL AND s."createdAt" >= t."accountingActivatedAt") AS missing_after_activation,
    COUNT(*) FILTER (WHERE c.entries > 1) AS multiple
  FROM sources s JOIN "Store" t ON t.id = s."storeId" LEFT JOIN source_counts c
    ON c."storeId" = s."storeId" AND c.kind = s.kind AND c."sourceId" = s.id
  GROUP BY s.kind
), review_documents AS (
  SELECT s.kind, s.id, COALESCE(c.entries, 0) AS posted_count
  FROM sources s LEFT JOIN source_counts c
    ON c."storeId" = s."storeId" AND c.kind = s.kind AND c."sourceId" = s.id
  WHERE c.entries IS DISTINCT FROM 1
  ORDER BY s.kind, s.id LIMIT 1000
), closed_cash AS (
  SELECT s.id, s."expectedAmount", s."countedAmount", s.difference,
    s."openingAmount" + COALESCE(SUM(m.amount) FILTER (WHERE m.method = 'CASH'), 0) AS calculated
  FROM "CashSession" s LEFT JOIN "CashMovement" m
    ON m."cashSessionId" = s.id AND m."storeId" = s."storeId"
  WHERE s."closedAt" IS NOT NULL GROUP BY s.id
), differences AS (
  SELECT s.id,
    COALESCE((SELECT SUM("inventoryValue") FROM "Inventory" WHERE "storeId" = s.id),0)
      - COALESCE((SELECT balance FROM account WHERE "storeId" = s.id AND code = '153'),0) AS stock,
    COALESCE((SELECT SUM(balance) FROM "Customer" WHERE "storeId" = s.id),0)
      - COALESCE((SELECT balance FROM account WHERE "storeId" = s.id AND code = '120'),0) AS customer,
    COALESCE((SELECT SUM(balance) FROM "Supplier" WHERE "storeId" = s.id),0)
      + COALESCE((SELECT balance FROM account WHERE "storeId" = s.id AND code = '320'),0) AS supplier
  FROM "Store" s
)
SELECT json_build_object(
  'stores', (SELECT COUNT(*) FROM differences),
  'storesWithAccountingActivationDate', (SELECT COUNT(*) FROM "Store" WHERE "accountingActivatedAt" IS NOT NULL),
  'unbalancedOrInvalidJournals', (SELECT COUNT(*) FROM journal WHERE lines < 2 OR foreign_account OR difference <> 0),
  'trialBalanceVsLedgerMismatch', (SELECT COUNT(*) FROM (
    SELECT j."storeId" FROM journal j GROUP BY j."storeId"
    HAVING SUM(j.difference) <> COALESCE((SELECT SUM(a.balance) FROM account a WHERE a."storeId" = j."storeId"),0)
  ) mismatch),
  'stockLedgerMismatchStores', (SELECT COUNT(*) FROM differences WHERE stock <> 0),
  'customerLedgerMismatchStores', (SELECT COUNT(*) FROM differences WHERE customer <> 0),
  'supplierLedgerMismatchStores', (SELECT COUNT(*) FROM differences WHERE supplier <> 0),
  'unknownStockValuation', (SELECT COUNT(*) FROM "Inventory" WHERE "inventoryValue" IS NULL),
  'closedCashSessions', (SELECT COUNT(*) FROM closed_cash),
  'closedCashMismatch', (SELECT COUNT(*) FROM closed_cash
    WHERE "expectedAmount" IS DISTINCT FROM calculated OR difference IS DISTINCT FROM "countedAmount" - calculated),
  'purchaseVatArithmeticMismatch', (SELECT COUNT(*) FROM "Purchase"
    WHERE "netAmount" IS NOT NULL AND "vatAmount" IS NOT NULL AND total <> "netAmount" + "vatAmount"),
  'purchaseVatUnknown', (SELECT COUNT(*) FROM "Purchase" WHERE "vatAmount" IS NULL),
  'postedSaleVatMismatch', (SELECT COUNT(*) FROM sale_components s JOIN sale_postings p
    ON s.id = p."sourceId" AND s."storeId" = p."storeId" WHERE s.vat <> p.vat),
  'postedSaleCostMismatch', (SELECT COUNT(*) FROM sale_components s JOIN sale_postings p
    ON s.id = p."sourceId" AND s."storeId" = p."storeId" WHERE s.unknown_cost = 0 AND s.cost <> p.cost),
  'salesWithUnknownCost', (SELECT COUNT(*) FROM sale_components WHERE unknown_cost > 0),
  'documentCoverage', (SELECT COALESCE(json_agg(coverage ORDER BY kind), '[]'::json) FROM coverage),
  'reviewBalanceDifferences', CASE WHEN current_setting('akilli.audit_details', true) = 'on'
    THEN (SELECT COALESCE(json_agg(json_build_object(
      'storeId', id, 'stock153', stock::text, 'customer120', customer::text, 'supplier320', supplier::text
    ) ORDER BY id), '[]'::json) FROM differences WHERE stock <> 0 OR customer <> 0 OR supplier <> 0)
    ELSE NULL END,
  'reviewDocuments', CASE WHEN current_setting('akilli.audit_details', true) = 'on'
    THEN (SELECT COALESCE(json_agg(review_documents ORDER BY kind, id), '[]'::json) FROM review_documents)
    ELSE NULL END
) AS audit;
