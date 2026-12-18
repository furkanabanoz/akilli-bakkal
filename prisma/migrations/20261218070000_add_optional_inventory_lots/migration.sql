-- Opt-in physical metadata only. No existing product is enabled or rewritten.
CREATE TABLE "ProductLotTracking" (
  "productId" TEXT NOT NULL, "storeId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true, "requiresExpiry" BOOLEAN NOT NULL DEFAULT false,
  "unitSnapshot" "ProductUnit" NOT NULL, "version" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductLotTracking_pkey" PRIMARY KEY ("productId"),
  CONSTRAINT "ProductLotTracking_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductLotTracking_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "ProductLotTracking_storeId_enabled_idx" ON "ProductLotTracking"("storeId", "enabled");
CREATE TABLE "InventoryLot" (
  "id" TEXT NOT NULL, "storeId" TEXT NOT NULL, "productId" TEXT NOT NULL, "code" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'AVAILABLE', "receivedQuantity" DECIMAL(12,3) NOT NULL,
  "remainingQuantity" DECIMAL(12,3) NOT NULL, "receiptUnitCost" DECIMAL(20,6), "costBasis" TEXT NOT NULL DEFAULT 'UNKNOWN',
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expiresOn" DATE,
  "sourceMovementId" TEXT, "sourceLotId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryLot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InventoryLot_state_check" CHECK ("state" IN ('AVAILABLE', 'UNASSIGNED', 'QUARANTINE')),
  CONSTRAINT "InventoryLot_costBasis_check" CHECK ("costBasis" IN ('UNKNOWN', 'RECEIPT', 'DECLARED')),
  CONSTRAINT "InventoryLot_quantity_check" CHECK ("receivedQuantity" >= 0 AND "remainingQuantity" >= 0 AND "remainingQuantity" <= 999999999.999 AND ("receiptUnitCost" IS NULL OR "receiptUnitCost" >= 0)),
  CONSTRAINT "InventoryLot_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InventoryLot_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ProductLotTracking"("productId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InventoryLot_sourceMovementId_fkey" FOREIGN KEY ("sourceMovementId") REFERENCES "StockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InventoryLot_sourceLotId_fkey" FOREIGN KEY ("sourceLotId") REFERENCES "InventoryLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "InventoryLot_storeId_productId_expiresOn_idx" ON "InventoryLot"("storeId", "productId", "expiresOn");
CREATE INDEX "InventoryLot_sourceMovementId_idx" ON "InventoryLot"("sourceMovementId");
CREATE INDEX "InventoryLot_sourceLotId_idx" ON "InventoryLot"("sourceLotId");
CREATE TABLE "LotAllocation" (
  "id" TEXT NOT NULL, "stockMovementId" TEXT NOT NULL, "lotId" TEXT NOT NULL,
  "quantityChange" DECIMAL(12,3) NOT NULL, "codeSnapshot" TEXT NOT NULL, "stateSnapshot" TEXT NOT NULL, "expirySnapshot" DATE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LotAllocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LotAllocation_quantity_check" CHECK ("quantityChange" <> 0),
  CONSTRAINT "LotAllocation_stockMovementId_fkey" FOREIGN KEY ("stockMovementId") REFERENCES "StockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LotAllocation_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "InventoryLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "LotAllocation_stockMovementId_lotId_key" ON "LotAllocation"("stockMovementId", "lotId");
CREATE INDEX "LotAllocation_lotId_createdAt_idx" ON "LotAllocation"("lotId", "createdAt");
