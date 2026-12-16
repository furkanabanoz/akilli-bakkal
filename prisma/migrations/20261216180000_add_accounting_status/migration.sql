BEGIN;

CREATE TYPE "AccountingStatus" AS ENUM (
    'LEGACY',
    'PREPARING',
    'ACTIVE'
);

ALTER TABLE "Store"
    ADD COLUMN "accountingStatus" "AccountingStatus" NOT NULL DEFAULT 'LEGACY',
    ADD COLUMN "accountingActivatedAt" TIMESTAMP(3);

ALTER TABLE "Store"
    ADD CONSTRAINT "Store_accounting_activation_check"
    CHECK (
        (
            "accountingStatus" = 'ACTIVE'
            AND "accountingActivatedAt" IS NOT NULL
        )
        OR
        (
            "accountingStatus" <> 'ACTIVE'
            AND "accountingActivatedAt" IS NULL
        )
    );

COMMIT;
