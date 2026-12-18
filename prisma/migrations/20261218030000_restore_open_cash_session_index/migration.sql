-- Restore the invariant defined by 20261210013000_add_cash_expenses.
-- Never close/delete existing sessions to make the index succeed.
DO $$
BEGIN
    IF to_regclass('public."CashSession_one_open_per_store"') IS NULL THEN
        CREATE UNIQUE INDEX "CashSession_one_open_per_store"
            ON "CashSession"("storeId") WHERE "closedAt" IS NULL;
    ELSIF NOT EXISTS (
        SELECT 1 FROM pg_index i
        WHERE i.indexrelid = to_regclass('public."CashSession_one_open_per_store"')
          AND i.indrelid = 'public."CashSession"'::regclass
          AND i.indisunique AND i.indisvalid AND i.indisready
          AND i.indnkeyatts = 1 AND i.indnatts = 1
          AND pg_get_indexdef(i.indexrelid, 1, true) = '"storeId"'
          AND pg_get_expr(i.indpred, i.indrelid) = '("closedAt" IS NULL)'
    ) THEN
        RAISE EXCEPTION 'CashSession_one_open_per_store exists with an incompatible definition';
    END IF;
END $$;
