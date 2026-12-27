-- Access is mediated by the trusted server, as with other private financial tables.
ALTER TABLE "ProductCreditLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductCreditSettlement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductCreditSettlementLine" ENABLE ROW LEVEL SECURITY;
