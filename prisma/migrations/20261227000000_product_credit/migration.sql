ALTER TABLE "Customer" ADD COLUMN "productCreditEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "ProductCreditLine" (
 "id" TEXT PRIMARY KEY,
 "storeId" TEXT NOT NULL REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "customerId" TEXT NOT NULL REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "saleItemId" TEXT NOT NULL REFERENCES "SaleItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "originalQuantity" DECIMAL(12,3) NOT NULL,
 "remainingQuantity" DECIMAL(12,3) NOT NULL,
 "originalAmount" DECIMAL(12,2) NOT NULL,
 "remainingOriginalAmount" DECIMAL(12,2) NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ProductCreditLine_quantity_check" CHECK ("originalQuantity" > 0 AND "remainingQuantity" BETWEEN 0 AND "originalQuantity"),
 CONSTRAINT "ProductCreditLine_amount_check" CHECK ("originalAmount" >= 0 AND "remainingOriginalAmount" BETWEEN 0 AND "originalAmount"),
 CONSTRAINT "ProductCreditLine_closed_check" CHECK ("remainingQuantity" > 0 OR "remainingOriginalAmount" = 0)
);
CREATE UNIQUE INDEX "ProductCreditLine_saleItemId_key" ON "ProductCreditLine"("saleItemId");
CREATE INDEX "ProductCreditLine_storeId_customerId_createdAt_idx" ON "ProductCreditLine"("storeId","customerId","createdAt");

CREATE TABLE "ProductCreditSettlement" (
 "id" TEXT PRIMARY KEY,
 "storeId" TEXT NOT NULL REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "customerId" TEXT NOT NULL REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorUserId" TEXT NOT NULL,
 "idempotencyKey" TEXT NOT NULL,
 "requestFingerprint" TEXT NOT NULL,
 "method" "PaymentMethod" NOT NULL,
 "originalAmount" DECIMAL(12,2) NOT NULL,
 "collectedAmount" DECIMAL(12,2) NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ProductCreditSettlement_amount_check" CHECK ("originalAmount" >= 0 AND "collectedAmount" > 0),
 CONSTRAINT "ProductCreditSettlement_method_check" CHECK ("method" IN ('CASH','CARD'))
);
CREATE UNIQUE INDEX "ProductCreditSettlement_storeId_idempotencyKey_key" ON "ProductCreditSettlement"("storeId","idempotencyKey");
CREATE INDEX "ProductCreditSettlement_storeId_customerId_createdAt_idx" ON "ProductCreditSettlement"("storeId","customerId","createdAt");

CREATE TABLE "ProductCreditSettlementLine" (
 "id" TEXT PRIMARY KEY,
 "settlementId" TEXT NOT NULL REFERENCES "ProductCreditSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "creditLineId" TEXT NOT NULL REFERENCES "ProductCreditLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "quantity" DECIMAL(12,3) NOT NULL,
 "unitPrice" DECIMAL(12,2) NOT NULL,
 "originalAmount" DECIMAL(12,2) NOT NULL,
 "collectedAmount" DECIMAL(12,2) NOT NULL,
 CONSTRAINT "ProductCreditSettlementLine_amount_check" CHECK ("quantity" > 0 AND "unitPrice" > 0 AND "originalAmount" >= 0 AND "collectedAmount" > 0 AND "collectedAmount" = round("quantity" * "unitPrice", 2))
);
CREATE UNIQUE INDEX "ProductCreditSettlementLine_settlementId_creditLineId_key" ON "ProductCreditSettlementLine"("settlementId","creditLineId");
CREATE INDEX "ProductCreditSettlementLine_creditLineId_idx" ON "ProductCreditSettlementLine"("creditLineId");
