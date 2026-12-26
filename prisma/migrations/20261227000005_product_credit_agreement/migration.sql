ALTER TABLE "Customer" ADD COLUMN "productCreditAgreementReference" VARCHAR(128), ADD COLUMN "productCreditAgreedAt" TIMESTAMP(3);
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_product_credit_agreement_check" CHECK (
  NOT "productCreditEnabled" OR (
    "productCreditAgreementReference" IS NOT NULL AND length(btrim("productCreditAgreementReference")) > 0 AND "productCreditAgreedAt" IS NOT NULL
  )
);
