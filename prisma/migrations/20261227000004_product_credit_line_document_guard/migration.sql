CREATE FUNCTION product_credit_check_line_document() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE doc text;
BEGIN
  SELECT "adjustmentDocumentReference" INTO doc FROM "ProductCreditSettlement" WHERE id = NEW."settlementId" FOR UPDATE;
  IF NEW."originalAmount" <> NEW."collectedAmount" AND (doc IS NULL OR btrim(doc) = '') THEN
    RAISE EXCEPTION 'PRODUCT_CREDIT_PRICE_DIFFERENCE_REQUIRES_DOCUMENT' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER product_credit_line_document_guard
BEFORE INSERT OR UPDATE ON "ProductCreditSettlementLine"
FOR EACH ROW EXECUTE FUNCTION product_credit_check_line_document();

CREATE FUNCTION product_credit_check_header_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."adjustmentDocumentReference" IS NULL AND EXISTS (
    SELECT 1 FROM "ProductCreditSettlementLine" WHERE "settlementId" = NEW.id AND "originalAmount" <> "collectedAmount"
  ) THEN
    RAISE EXCEPTION 'PRODUCT_CREDIT_PRICE_DIFFERENCE_REQUIRES_DOCUMENT' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER product_credit_header_document_guard
BEFORE UPDATE OF "adjustmentDocumentReference" ON "ProductCreditSettlement"
FOR EACH ROW EXECUTE FUNCTION product_credit_check_header_document();
