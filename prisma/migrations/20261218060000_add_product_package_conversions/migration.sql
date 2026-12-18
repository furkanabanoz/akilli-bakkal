-- Existing base-unit barcode behavior is unchanged; package definitions are opt-in.
CREATE TABLE "ProductPackage" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "baseQuantity" DECIMAL(12,3) NOT NULL,
  "baseUnitSnapshot" "ProductUnit" NOT NULL,
  "barcodeId" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductPackage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductPackage_factor_check" CHECK ("baseQuantity" > 0 AND "baseQuantity" <= 10000 AND ("baseUnitSnapshot" <> 'PIECE' OR "baseQuantity" = trunc("baseQuantity"))),
  CONSTRAINT "ProductPackage_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductPackage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductPackage_barcodeId_fkey" FOREIGN KEY ("barcodeId") REFERENCES "ProductBarcode"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductPackage_barcodeId_key" ON "ProductPackage"("barcodeId");
CREATE UNIQUE INDEX "ProductPackage_productId_name_key" ON "ProductPackage"("productId", "name");
CREATE INDEX "ProductPackage_storeId_productId_idx" ON "ProductPackage"("storeId", "productId");
ALTER TABLE "PurchaseItem" ADD COLUMN "packageId" TEXT;
ALTER TABLE "PurchaseItem" ADD COLUMN "packageName" TEXT;
ALTER TABLE "PurchaseItem" ADD COLUMN "packageQuantity" DECIMAL(12,3);
ALTER TABLE "PurchaseItem" ADD COLUMN "packageUnitCost" DECIMAL(12,2);
ALTER TABLE "PurchaseItem" ADD COLUMN "packageFactor" DECIMAL(12,3);
-- Strict precision widening: every existing NUMERIC(12,2) value fits NUMERIC(20,6) exactly.
ALTER TABLE "PurchaseItem" ALTER COLUMN "unitCost" TYPE DECIMAL(20,6);
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "ProductPackage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
