-- Preserve existing recommendation decisions while aligning the database
-- contract with the server action and the UI.
-- READ, DISMISSED and ACCEPTED are durable; only SNOOZED expires.
DO $$
DECLARE
  constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = '"SmartRecommendationState"'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status%'
      AND pg_get_constraintdef(oid) LIKE '%expiresAt%'
  LOOP
    EXECUTE format('ALTER TABLE "SmartRecommendationState" DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE "SmartRecommendationState"
  DROP CONSTRAINT IF EXISTS "SmartRecommendationState_status_check";

ALTER TABLE "SmartRecommendationState"
  ADD CONSTRAINT "SmartRecommendationState_status_check"
  CHECK ("status" IN ('READ', 'DISMISSED', 'SNOOZED', 'ACCEPTED'));

ALTER TABLE "SmartRecommendationState"
  ADD CONSTRAINT "SmartRecommendationState_expiry_check"
  CHECK (
    ("status" = 'SNOOZED' AND "expiresAt" IS NOT NULL)
    OR ("status" IN ('READ', 'DISMISSED', 'ACCEPTED') AND "expiresAt" IS NULL)
  );
