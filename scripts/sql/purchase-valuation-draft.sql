-- AlterTable
ALTER TABLE "Inventory" ADD COLUMN     "averageCost" DECIMAL(20,6),
ADD COLUMN     "inventoryValue" DECIMAL(20,2);

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "discountAmount" DECIMAL(12,2),
ADD COLUMN     "dueDate" TIMESTAMP(3),
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "invoiceDate" TIMESTAMP(3),
ADD COLUMN     "netAmount" DECIMAL(12,2),
ADD COLUMN     "requestFingerprint" TEXT,
ADD COLUMN     "vatAmount" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "PurchaseItem" ADD COLUMN     "discountAmount" DECIMAL(12,2),
ADD COLUMN     "netAmount" DECIMAL(12,2),
ADD COLUMN     "priceIncludesVat" BOOLEAN,
ADD COLUMN     "vatAmount" DECIMAL(12,2),
ADD COLUMN     "vatRate" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "SaleItem" ADD COLUMN     "costAmount" DECIMAL(20,2),
ALTER COLUMN "unitCost" SET DATA TYPE DECIMAL(20,6);

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "unitCost" DECIMAL(20,6),
ADD COLUMN     "valueAfter" DECIMAL(20,2),
ADD COLUMN     "valueBefore" DECIMAL(20,2),
ADD COLUMN     "valueChange" DECIMAL(20,2);

-- AlterTable
ALTER TABLE "Store" DROP COLUMN "privacyPasswordHash";

-- AlterTable
ALTER TABLE "SupplierLedgerEntry" ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "requestFingerprint" TEXT;

-- CreateIndex
CREATE INDEX "Purchase_storeId_dueDate_idx" ON "Purchase"("storeId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_storeId_idempotencyKey_key" ON "Purchase"("storeId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierLedgerEntry_storeId_idempotencyKey_key" ON "SupplierLedgerEntry"("storeId", "idempotencyKey");

