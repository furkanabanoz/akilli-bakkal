BEGIN;

ALTER TABLE "Expense"
    ADD COLUMN "paymentChannel" "SupplierPaymentChannel",
    ALTER COLUMN "method" DROP NOT NULL;

COMMIT;
