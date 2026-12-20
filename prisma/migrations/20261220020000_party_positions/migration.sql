CREATE TABLE "PartyPosition" (
  "id" TEXT PRIMARY KEY,
  "storeId" TEXT NOT NULL REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "customerId" TEXT,
  "supplierId" TEXT,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('ORDER_ADVANCE', 'EXCESS', 'RETURN')),
  "origin" TEXT NOT NULL CHECK ("origin" IN ('CASH', 'BANK', 'OPENING', 'REVIEW', 'RETURN_DOCUMENT')),
  "reference" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL CHECK ("amount" > 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("customerId" IS NULL) <> ("supplierId" IS NULL))
);
CREATE UNIQUE INDEX "PartyPosition_storeId_requestKey_key" ON "PartyPosition"("storeId","requestKey");
CREATE INDEX "PartyPosition_storeId_customerId_createdAt_idx" ON "PartyPosition"("storeId","customerId","createdAt");
CREATE INDEX "PartyPosition_storeId_supplierId_createdAt_idx" ON "PartyPosition"("storeId","supplierId","createdAt");

CREATE TABLE "PartyPositionEvent" (
  "id" TEXT PRIMARY KEY,
  "positionId" TEXT NOT NULL REFERENCES "PartyPosition"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('OPEN', 'APPLY', 'SETTLE_CASH', 'SETTLE_BANK', 'REVERSE')),
  "amount" DECIMAL(12,2) NOT NULL CHECK ("amount" > 0),
  "documentId" TEXT,
  "reversalOf" TEXT UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("positionId","requestKey"),
  CHECK (("kind" = 'REVERSE') = ("reversalOf" IS NOT NULL))
);
CREATE INDEX "PartyPositionEvent_documentId_idx" ON "PartyPositionEvent"("documentId");
ALTER TABLE "PartyPosition" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PartyPositionEvent" ENABLE ROW LEVEL SECURITY;
ALTER TYPE "CustomerLedgerType" ADD VALUE 'OFFSET';
ALTER TYPE "SupplierLedgerType" ADD VALUE 'OFFSET';
