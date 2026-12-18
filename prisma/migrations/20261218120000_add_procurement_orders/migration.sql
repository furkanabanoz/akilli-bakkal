BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TYPE "ProcurementStatus" AS ENUM ('DRAFT', 'APPROVED', 'PARTIAL', 'RECEIVED', 'CANCELLED');

CREATE TABLE "ProcurementOrder" (
  "id" TEXT PRIMARY KEY,
  "storeId" TEXT NOT NULL REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "supplierId" TEXT NOT NULL REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "status" "ProcurementStatus" NOT NULL DEFAULT 'DRAFT',
  "reference" TEXT NOT NULL,
  "expectedAt" TIMESTAMP(3),
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "ProcurementOrder_storeId_reference_key" ON "ProcurementOrder"("storeId", "reference");
CREATE INDEX "ProcurementOrder_storeId_status_createdAt_idx" ON "ProcurementOrder"("storeId", "status", "createdAt");
CREATE INDEX "ProcurementOrder_supplierId_createdAt_idx" ON "ProcurementOrder"("supplierId", "createdAt");

CREATE TABLE "ProcurementOrderLine" (
  "orderId" TEXT NOT NULL REFERENCES "ProcurementOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "productId" TEXT NOT NULL REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "unit" "ProductUnit" NOT NULL,
  "quantity" DECIMAL(12,3) NOT NULL CHECK ("quantity" > 0),
  "received" DECIMAL(12,3) NOT NULL DEFAULT 0 CHECK ("received" >= 0 AND "received" <= "quantity"),
  PRIMARY KEY ("orderId", "productId")
);
CREATE INDEX "ProcurementOrderLine_productId_idx" ON "ProcurementOrderLine"("productId");

CREATE TABLE "ProcurementReceipt" (
  "purchaseId" TEXT PRIMARY KEY REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "orderId" TEXT NOT NULL REFERENCES "ProcurementOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "ProcurementReceipt_orderId_idx" ON "ProcurementReceipt"("orderId");

ALTER TABLE "ProcurementOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProcurementOrderLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProcurementReceipt" ENABLE ROW LEVEL SECURITY;

COMMIT;
