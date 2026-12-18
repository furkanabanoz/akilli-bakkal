ALTER TABLE "Customer"
  ADD COLUMN "creditLimit" DECIMAL(12,2),
  ADD COLUMN "creditPolicy" TEXT NOT NULL DEFAULT 'BLOCK',
  ADD COLUMN "paymentTermDays" INTEGER,
  ADD COLUMN "creditNote" TEXT,
  ADD COLUMN "customerGroup" TEXT,
  ADD CONSTRAINT "Customer_credit_limit_check" CHECK ("creditLimit" >= 0),
  ADD CONSTRAINT "Customer_credit_policy_check" CHECK ("creditPolicy" IN ('BLOCK', 'APPROVAL', 'WARN')),
  ADD CONSTRAINT "Customer_payment_term_check" CHECK ("paymentTermDays" BETWEEN 0 AND 365);
ALTER TABLE "CustomerLedgerEntry" ADD COLUMN "dueOn" DATE;
