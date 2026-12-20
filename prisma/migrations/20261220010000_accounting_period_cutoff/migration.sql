ALTER TABLE "Store" ADD COLUMN "accountingClosedBefore" TIMESTAMP(3);

CREATE FUNCTION public.reject_closed_journal_posting() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  cutoff timestamp;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW."storeId"));
  IF TG_OP = 'UPDATE' THEN
    IF OLD."storeId" <> NEW."storeId" THEN
      RAISE EXCEPTION 'JOURNAL_STORE_IMMUTABLE' USING ERRCODE = '23514';
    END IF;
    SELECT "accountingClosedBefore" INTO cutoff FROM public."Store" WHERE id = OLD."storeId";
    IF OLD."entryDate" < cutoff THEN
      RAISE EXCEPTION 'ACCOUNTING_PERIOD_CLOSED' USING ERRCODE = '23514';
    END IF;
  END IF;
  SELECT "accountingClosedBefore" INTO cutoff FROM public."Store" WHERE id = NEW."storeId";
  IF NEW."entryDate" < cutoff THEN
    RAISE EXCEPTION 'ACCOUNTING_PERIOD_CLOSED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER reject_closed_journal_posting
BEFORE INSERT OR UPDATE OF "entryDate", "storeId", "status" ON "JournalEntry"
FOR EACH ROW EXECUTE FUNCTION public.reject_closed_journal_posting();
