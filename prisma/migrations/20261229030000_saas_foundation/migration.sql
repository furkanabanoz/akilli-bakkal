-- Additive SaaS schema. No enrollment, seed or access enforcement.
CREATE TYPE "SaasSubscriptionState" AS ENUM ('TRIAL','ACTIVE','PAST_DUE','CANCELED','SUSPENDED');
CREATE TYPE "SaasBillingInterval" AS ENUM ('MONTH','YEAR');
CREATE TABLE "SaasPlan" (
 "id" TEXT PRIMARY KEY, "code" TEXT NOT NULL UNIQUE, "name" TEXT NOT NULL,
 "enabled" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "SaasPlanPrice" (
 "id" TEXT PRIMARY KEY, "planId" TEXT NOT NULL REFERENCES "SaasPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "version" INTEGER NOT NULL CHECK ("version">0), "interval" "SaasBillingInterval" NOT NULL,
 "amountMinor" INTEGER NOT NULL CHECK ("amountMinor">=0), "currency" TEXT NOT NULL DEFAULT 'TRY' CHECK ("currency"='TRY'),
 "entitlements" JSONB NOT NULL CHECK (jsonb_typeof("entitlements")='object'),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE ("planId","interval","version")
);
CREATE TABLE "SaasSubscription" (
 "id" TEXT PRIMARY KEY, "storeId" TEXT NOT NULL UNIQUE REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "priceId" TEXT NOT NULL REFERENCES "SaasPlanPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "state" "SaasSubscriptionState" NOT NULL, "accessUntil" TIMESTAMP(3) NOT NULL, "graceUntil" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CHECK ("graceUntil" IS NULL OR "graceUntil">="accessUntil")
);
CREATE INDEX "SaasSubscription_state_accessUntil_idx" ON "SaasSubscription"("state","accessUntil");
CREATE TABLE "SaasPlatformAdmin" (
 "id" TEXT PRIMARY KEY, "identityIssuer" TEXT NOT NULL, "identitySubject" TEXT NOT NULL,
 "active" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL, UNIQUE ("identityIssuer","identitySubject")
);
CREATE TABLE "SaasPayment" (
 "id" TEXT PRIMARY KEY,
 "subscriptionId" TEXT NOT NULL REFERENCES "SaasSubscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "priceId" TEXT NOT NULL REFERENCES "SaasPlanPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "recordedById" TEXT NOT NULL REFERENCES "SaasPlatformAdmin"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "bankReference" TEXT NOT NULL UNIQUE, "idempotencyKey" TEXT NOT NULL UNIQUE,
 "amountMinor" INTEGER NOT NULL CHECK ("amountMinor">0), "currency" TEXT NOT NULL DEFAULT 'TRY' CHECK ("currency"='TRY'),
 "receivedAt" TIMESTAMP(3) NOT NULL, "periodStart" TIMESTAMP(3) NOT NULL, "periodEnd" TIMESTAMP(3) NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CHECK ("periodEnd">"periodStart")
);
CREATE INDEX "SaasPayment_subscriptionId_createdAt_idx" ON "SaasPayment"("subscriptionId","createdAt");
CREATE TABLE "SaasPlatformAudit" (
 "id" TEXT PRIMARY KEY,
 "actorId" TEXT NOT NULL REFERENCES "SaasPlatformAdmin"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "action" TEXT NOT NULL, "targetType" TEXT NOT NULL, "targetId" TEXT NOT NULL,
 "requestId" TEXT NOT NULL UNIQUE, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SaasPlatformAudit_targetType_targetId_createdAt_idx" ON "SaasPlatformAudit"("targetType","targetId","createdAt");
-- Deny direct Data API access; application service authorization is still required.
DO $guard$
DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['SaasPlan','SaasPlanPrice','SaasSubscription','SaasPlatformAdmin','SaasPayment','SaasPlatformAudit'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC',t);
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I',t,r);
   END IF;
  END LOOP;
 END LOOP;
END $guard$;
