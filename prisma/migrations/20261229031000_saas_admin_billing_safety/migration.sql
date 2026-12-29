-- Existing stores are explicitly grandfathered; registrations after this migration are not.
ALTER TABLE "Store" ADD COLUMN "saasLegacyAccess" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Store" ALTER COLUMN "saasLegacyAccess" SET DEFAULT false;
ALTER TABLE "Store" ADD COLUMN "saasQuotaRevision" BIGINT NOT NULL DEFAULT 0;

-- The preceding foundation is an unlaunched additive draft. Refuse to guess
-- historical payment or audit snapshots if someone has already used it.
DO $guard$
BEGIN
 IF EXISTS (SELECT 1 FROM "SaasPayment") OR EXISTS (SELECT 1 FROM "SaasPlatformAudit") THEN
   RAISE EXCEPTION 'SaaS draft contains history; explicit reconciliation required';
 END IF;
END $guard$;
ALTER TABLE "SaasPlatformAdmin"
 ADD COLUMN "passwordHash" TEXT,
 ADD COLUMN "totpSecretCiphertext" TEXT,
 ADD COLUMN "lastTotpStep" BIGINT;
ALTER TABLE "SaasPayment"
 ADD COLUMN "previousState" "SaasSubscriptionState" NOT NULL,
 ADD COLUMN "previousAccessUntil" TIMESTAMP(3) NOT NULL,
 ADD COLUMN "previousGraceUntil" TIMESTAMP(3),
 ADD COLUMN "previousPriceId" TEXT NOT NULL REFERENCES "SaasPlanPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 ADD COLUMN "appliedGraceUntil" TIMESTAMP(3),
 ADD CHECK ("previousGraceUntil" IS NULL OR "previousGraceUntil" >= "previousAccessUntil"),
 ADD CHECK ("appliedGraceUntil" IS NULL OR "appliedGraceUntil" >= "periodEnd");
ALTER TABLE "SaasPlatformAudit" ADD COLUMN "requestHash" TEXT NOT NULL CHECK ("requestHash" ~ '^[0-9a-f]{64}$');
CREATE TABLE "SaasPaymentReversal" (
 "id" TEXT PRIMARY KEY, "paymentId" TEXT NOT NULL UNIQUE REFERENCES "SaasPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "recordedById" TEXT NOT NULL REFERENCES "SaasPlatformAdmin"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "reason" TEXT NOT NULL CHECK (char_length(btrim("reason")) BETWEEN 5 AND 500),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "SaasPlatformSession" (
 "id" TEXT PRIMARY KEY, "tokenHash" TEXT NOT NULL UNIQUE CHECK ("tokenHash" ~ '^[0-9a-f]{64}$'),
 "adminId" TEXT NOT NULL REFERENCES "SaasPlatformAdmin"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK ("expiresAt" > "createdAt")
);
CREATE INDEX "SaasPlatformSession_adminId_idx" ON "SaasPlatformSession"("adminId");
CREATE INDEX "SaasPlatformSession_expiresAt_idx" ON "SaasPlatformSession"("expiresAt");
CREATE TABLE "SaasPlatformAuthThrottle" (
 "key" TEXT PRIMARY KEY, "attempts" INTEGER NOT NULL CHECK ("attempts" >= 0),
 "windowStart" TIMESTAMP(3) NOT NULL,
 "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "SaasPlatformAuthThrottle_windowStart_idx" ON "SaasPlatformAuthThrottle"("windowStart");
DO $guard$
DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['SaasPaymentReversal','SaasPlatformSession','SaasPlatformAuthThrottle'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC',t);
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I',t,r);
   END IF;
  END LOOP;
 END LOOP;
END $guard$;

-- Recorded prices, payments, reversals and platform audit events are append-only.
CREATE FUNCTION public.saas_reject_history_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $function$
BEGIN
 RAISE EXCEPTION 'SaaS financial and audit history is immutable' USING ERRCODE = '23514';
END $function$;
REVOKE ALL ON FUNCTION public.saas_reject_history_mutation() FROM PUBLIC;
DO $guard$
DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['SaasPlanPrice','SaasPayment','SaasPaymentReversal','SaasPlatformAudit'] LOOP
  EXECUTE format('CREATE TRIGGER saas_history_immutable BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.saas_reject_history_mutation()',t);
  EXECUTE format('CREATE TRIGGER saas_history_no_truncate BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.saas_reject_history_mutation()',t);
  EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.%I FROM PUBLIC',t);
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.%I FROM %I',t,r);
   END IF;
  END LOOP;
 END LOOP;
END $guard$;
