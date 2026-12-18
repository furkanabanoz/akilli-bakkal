ALTER TYPE "StockMovementType" ADD VALUE 'PURCHASE_RETURN';
ALTER TYPE "SupplierLedgerType" ADD VALUE 'PURCHASE_RETURN';
ALTER TYPE "JournalSourceType" ADD VALUE 'PURCHASE_RETURN';
ALTER TABLE "SupplierLedgerEntry"
  ADD COLUMN "returnItemId" TEXT REFERENCES "PurchaseItem"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "returnReference" TEXT,
  ADD COLUMN "returnQuantity" DECIMAL(12,3),
  ADD COLUMN "returnVat" DECIMAL(12,2),
  ADD COLUMN "returnMovementId" TEXT REFERENCES "StockMovement"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "supplier_return_fields" CHECK (
    CASE WHEN type::text = 'PURCHASE_RETURN' THEN
      "returnItemId" IS NOT NULL AND "returnMovementId" IS NOT NULL AND "purchaseId" IS NOT NULL
      AND "returnReference" IS NOT NULL AND "returnQuantity" IS NOT NULL AND "returnQuantity" > 0
      AND "returnVat" IS NOT NULL AND "returnVat" BETWEEN 0 AND -amount AND amount < 0
    ELSE num_nonnulls("returnItemId","returnReference","returnQuantity","returnVat","returnMovementId") = 0 END);
CREATE UNIQUE INDEX "SupplierLedgerEntry_returnMovementId_key" ON "SupplierLedgerEntry"("returnMovementId");
CREATE UNIQUE INDEX "SupplierLedgerEntry_returnItemId_returnReference_key" ON "SupplierLedgerEntry"("returnItemId","returnReference");
