ALTER TABLE "ProductCreditSettlement"
ADD CONSTRAINT "ProductCreditSettlement_adjustment_document_check"
CHECK (
  ("adjustmentDocumentReference" IS NULL OR length(btrim("adjustmentDocumentReference")) > 0)
  AND ("originalAmount" = "collectedAmount" OR "adjustmentDocumentReference" IS NOT NULL)
);
