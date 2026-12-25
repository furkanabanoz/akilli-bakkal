CREATE TABLE "AssistantDraftConsumption" (
    "proofId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "consumedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AssistantDraftConsumption_pkey" PRIMARY KEY ("proofId")
);

CREATE UNIQUE INDEX "AssistantDraftConsumption_orderId_key"
ON "AssistantDraftConsumption"("orderId");

CREATE INDEX "AssistantDraftConsumption_storeId_expiresAt_idx"
ON "AssistantDraftConsumption"("storeId", "expiresAt");

ALTER TABLE "AssistantDraftConsumption" ENABLE ROW LEVEL SECURITY;
