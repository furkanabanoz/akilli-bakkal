ALTER TABLE "CustomerLedgerEntry" ADD COLUMN "productCreditSettlementId" TEXT;
ALTER TABLE "ProductCreditSettlement" ADD CONSTRAINT "ProductCreditSettlement_id_storeId_customerId_key" UNIQUE ("id", "storeId", "customerId");
CREATE UNIQUE INDEX "CustomerLedgerEntry_productCreditSettlementId_key" ON "CustomerLedgerEntry"("productCreditSettlementId");
ALTER TABLE "CustomerLedgerEntry" ADD CONSTRAINT "CustomerLedgerEntry_productCreditSettlementId_storeId_customerId_fkey" FOREIGN KEY ("productCreditSettlementId", "storeId", "customerId") REFERENCES "ProductCreditSettlement"("id", "storeId", "customerId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerLedgerEntry" ADD CONSTRAINT "CustomerLedgerEntry_product_credit_payment_check" CHECK ("productCreditSettlementId" IS NULL OR "type" = 'PAYMENT');
