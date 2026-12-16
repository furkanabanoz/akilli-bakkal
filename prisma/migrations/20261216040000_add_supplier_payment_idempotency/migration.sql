ALTER TABLE "SupplierLedgerEntry"
ADD COLUMN "idempotencyKey" TEXT,
ADD COLUMN "requestFingerprint" TEXT;

CREATE UNIQUE INDEX "SupplierLedgerEntry_storeId_idempotencyKey_key"
ON "SupplierLedgerEntry"("storeId", "idempotencyKey");
