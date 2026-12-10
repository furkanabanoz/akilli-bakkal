CREATE TYPE "SaleStatus" AS ENUM ('COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED', 'VOIDED');
CREATE TYPE "SaleReturnType" AS ENUM ('RETURN', 'CANCELLATION');
ALTER TYPE "CashMovementType" ADD VALUE 'RETURN';

ALTER TABLE "Sale"
    ADD COLUMN "subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    ADD COLUMN "discountTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    ADD COLUMN "cashReceived" DECIMAL(12,2),
    ADD COLUMN "changeDue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    ADD COLUMN "status" "SaleStatus" NOT NULL DEFAULT 'COMPLETED',
    ADD COLUMN "returnVersion" INTEGER NOT NULL DEFAULT 0;
UPDATE "Sale" SET "subtotal" = "total";

ALTER TABLE "SaleItem"
    ADD COLUMN "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "StockMovement" ADD COLUMN "saleReturnId" TEXT;
ALTER TABLE "CustomerLedgerEntry" ADD COLUMN "saleReturnId" TEXT;
ALTER TABLE "CashMovement" ADD COLUMN "saleReturnId" TEXT;

CREATE TABLE "SaleReturn" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "SaleReturnType" NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SaleReturn_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SaleReturnItem" (
    "id" TEXT NOT NULL,
    "returnId" TEXT NOT NULL,
    "saleItemId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "lineTotal" DECIMAL(12,2) NOT NULL,
    CONSTRAINT "SaleReturnItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CashMovement_saleReturnId_key" ON "CashMovement"("saleReturnId");
CREATE INDEX "SaleReturn_storeId_createdAt_idx" ON "SaleReturn"("storeId", "createdAt");
CREATE INDEX "SaleReturn_saleId_createdAt_idx" ON "SaleReturn"("saleId", "createdAt");
CREATE INDEX "SaleReturn_userId_createdAt_idx" ON "SaleReturn"("userId", "createdAt");
CREATE INDEX "SaleReturnItem_returnId_idx" ON "SaleReturnItem"("returnId");
CREATE INDEX "SaleReturnItem_saleItemId_idx" ON "SaleReturnItem"("saleItemId");
CREATE INDEX "StockMovement_saleReturnId_idx" ON "StockMovement"("saleReturnId");
CREATE INDEX "CustomerLedgerEntry_saleReturnId_idx" ON "CustomerLedgerEntry"("saleReturnId");

ALTER TABLE "SaleReturn" ADD CONSTRAINT "SaleReturn_storeId_fkey"
    FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SaleReturn" ADD CONSTRAINT "SaleReturn_saleId_fkey"
    FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SaleReturn" ADD CONSTRAINT "SaleReturn_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SaleReturnItem" ADD CONSTRAINT "SaleReturnItem_returnId_fkey"
    FOREIGN KEY ("returnId") REFERENCES "SaleReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SaleReturnItem" ADD CONSTRAINT "SaleReturnItem_saleItemId_fkey"
    FOREIGN KEY ("saleItemId") REFERENCES "SaleItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_saleReturnId_fkey"
    FOREIGN KEY ("saleReturnId") REFERENCES "SaleReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerLedgerEntry" ADD CONSTRAINT "CustomerLedgerEntry_saleReturnId_fkey"
    FOREIGN KEY ("saleReturnId") REFERENCES "SaleReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_saleReturnId_fkey"
    FOREIGN KEY ("saleReturnId") REFERENCES "SaleReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
