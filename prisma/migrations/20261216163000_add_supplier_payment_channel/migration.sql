BEGIN;

CREATE TYPE "SupplierPaymentChannel" AS ENUM (
  'CASH',
  'BANK_TRANSFER',
  'DEBIT_CARD',
  'CREDIT_CARD'
);

ALTER TABLE "SupplierLedgerEntry"
ADD COLUMN "paymentChannel" "SupplierPaymentChannel";

COMMIT;
