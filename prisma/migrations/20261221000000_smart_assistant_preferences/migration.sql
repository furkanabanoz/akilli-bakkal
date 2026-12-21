CREATE TABLE "SmartAssistantSettings" (
  "storeId" TEXT PRIMARY KEY REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "enabled" BOOLEAN NOT NULL DEFAULT TRUE,
  "leadTimeDays" INTEGER CHECK ("leadTimeDays" BETWEEN 0 AND 365),
  "safetyStock" DECIMAL(11,3) CHECK ("safetyStock" >= 0),
  CHECK (("leadTimeDays" IS NULL) = ("safetyStock" IS NULL))
);

CREATE TABLE "SmartRecommendationState" (
  "storeId" TEXT NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "fingerprint" TEXT NOT NULL CHECK (length("fingerprint") BETWEEN 1 AND 100),
  "evidence" INTEGER NOT NULL CHECK ("evidence" > 0),
  "status" TEXT NOT NULL CHECK ("status" IN ('READ', 'DISMISSED', 'SNOOZED')),
  "expiresAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("storeId", "userId", "fingerprint"),
  CHECK (("status" = 'READ') = ("expiresAt" IS NULL))
);

CREATE INDEX "SmartRecommendationState_userId_idx" ON "SmartRecommendationState"("userId");
ALTER TABLE "SmartAssistantSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SmartRecommendationState" ENABLE ROW LEVEL SECURITY;
