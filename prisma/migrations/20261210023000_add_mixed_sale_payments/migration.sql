ALTER TYPE "PaymentMethod" ADD VALUE 'MIXED';

CREATE TABLE "SalePayment" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    CONSTRAINT "SalePayment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SaleReturnPayment" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "saleReturnId" TEXT NOT NULL,
    "salePaymentId" TEXT,
    "method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    CONSTRAINT "SaleReturnPayment_pkey" PRIMARY KEY ("id")
);

INSERT INTO "SalePayment" ("id", "storeId", "saleId", "method", "amount")
SELECT 'legacy_sale_payment_' || "id", "storeId", "id", "paymentMethod", "total"
FROM "Sale"
;

INSERT INTO "SaleReturnPayment" ("id", "storeId", "saleReturnId", "salePaymentId", "method", "amount")
SELECT
    'legacy_return_payment_' || sr."id",
    sr."storeId",
    sr."id",
    sp."id",
    sr."method",
    sr."total"
FROM "SaleReturn" sr
LEFT JOIN "SalePayment" sp
    ON sp."saleId" = sr."saleId"
    AND sp."method" = sr."method";

CREATE UNIQUE INDEX "SalePayment_saleId_method_key" ON "SalePayment"("saleId", "method");
CREATE INDEX "SalePayment_storeId_method_idx" ON "SalePayment"("storeId", "method");
CREATE INDEX "SaleReturnPayment_storeId_method_idx" ON "SaleReturnPayment"("storeId", "method");
CREATE INDEX "SaleReturnPayment_saleReturnId_idx" ON "SaleReturnPayment"("saleReturnId");
CREATE INDEX "SaleReturnPayment_salePaymentId_idx" ON "SaleReturnPayment"("salePaymentId");

ALTER TABLE "SalePayment"
    ADD CONSTRAINT "SalePayment_storeId_fkey"
    FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "SalePayment_saleId_fkey"
    FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SaleReturnPayment"
    ADD CONSTRAINT "SaleReturnPayment_storeId_fkey"
    FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "SaleReturnPayment_saleReturnId_fkey"
    FOREIGN KEY ("saleReturnId") REFERENCES "SaleReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "SaleReturnPayment_salePaymentId_fkey"
    FOREIGN KEY ("salePaymentId") REFERENCES "SalePayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DROP INDEX "CashMovement_saleReturnId_key";
CREATE INDEX "CashMovement_saleReturnId_idx" ON "CashMovement"("saleReturnId");
