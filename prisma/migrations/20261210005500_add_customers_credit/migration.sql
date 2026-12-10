ALTER TYPE "PaymentMethod" ADD VALUE 'CREDIT';

CREATE TYPE "CustomerLedgerType" AS ENUM ('CREDIT_SALE', 'PAYMENT', 'SALE_RETURN');

CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "balance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerLedgerEntry" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "saleId" TEXT,
    "userId" TEXT,
    "type" "CustomerLedgerType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "balanceAfter" DECIMAL(12,2) NOT NULL,
    "method" "PaymentMethod",
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerLedgerEntry_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Sale" ADD COLUMN "customerId" TEXT;

CREATE INDEX "Customer_storeId_name_idx" ON "Customer"("storeId", "name");
CREATE INDEX "Customer_storeId_active_idx" ON "Customer"("storeId", "active");
CREATE INDEX "CustomerLedgerEntry_storeId_customerId_createdAt_idx"
    ON "CustomerLedgerEntry"("storeId", "customerId", "createdAt");
CREATE INDEX "CustomerLedgerEntry_saleId_idx" ON "CustomerLedgerEntry"("saleId");
CREATE INDEX "Sale_customerId_createdAt_idx" ON "Sale"("customerId", "createdAt");

ALTER TABLE "Customer"
    ADD CONSTRAINT "Customer_storeId_fkey"
    FOREIGN KEY ("storeId") REFERENCES "Store"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerLedgerEntry"
    ADD CONSTRAINT "CustomerLedgerEntry_storeId_fkey"
    FOREIGN KEY ("storeId") REFERENCES "Store"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerLedgerEntry"
    ADD CONSTRAINT "CustomerLedgerEntry_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerLedgerEntry"
    ADD CONSTRAINT "CustomerLedgerEntry_saleId_fkey"
    FOREIGN KEY ("saleId") REFERENCES "Sale"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerLedgerEntry"
    ADD CONSTRAINT "CustomerLedgerEntry_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Sale"
    ADD CONSTRAINT "Sale_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
