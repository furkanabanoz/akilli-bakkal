ALTER TABLE "Sale"
    ADD COLUMN "idempotencyKey" TEXT,
    ADD COLUMN "requestFingerprint" TEXT;

CREATE UNIQUE INDEX "Sale_storeId_idempotencyKey_key"
    ON "Sale"("storeId", "idempotencyKey");
