-- Preserve the nullable TEXT column already present in existing installations.
-- Fail on an incompatible definition instead of silently changing existing data.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'Store'
          AND column_name = 'privacyPasswordHash'
          AND (data_type <> 'text' OR is_nullable <> 'YES' OR column_default IS NOT NULL)
    ) THEN
        RAISE EXCEPTION 'Store.privacyPasswordHash has an incompatible definition';
    END IF;
END $$;

ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "privacyPasswordHash" TEXT;
