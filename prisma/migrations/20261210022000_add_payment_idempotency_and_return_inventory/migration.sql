ALTER TABLE "CustomerLedgerEntry"
    ADD COLUMN "idempotencyKey" TEXT,
    ADD COLUMN "requestFingerprint" TEXT;

CREATE UNIQUE INDEX "CustomerLedgerEntry_storeId_idempotencyKey_key"
    ON "CustomerLedgerEntry"("storeId", "idempotencyKey");

ALTER TABLE "SaleReturnItem"
    ADD COLUMN "inventoryId" TEXT;

ALTER TABLE "SaleReturnItem"
    ADD CONSTRAINT "SaleReturnItem_inventoryId_fkey"
    FOREIGN KEY ("inventoryId") REFERENCES "Inventory"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
