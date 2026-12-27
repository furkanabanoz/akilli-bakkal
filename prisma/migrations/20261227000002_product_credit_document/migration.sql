ALTER TABLE "ProductCreditSettlement" ADD COLUMN "adjustmentDocumentReference" VARCHAR(128);
CREATE UNIQUE INDEX "ProductCreditSettlement_storeId_adjustmentDocumentReference_key" ON "ProductCreditSettlement"("storeId", "adjustmentDocumentReference");
