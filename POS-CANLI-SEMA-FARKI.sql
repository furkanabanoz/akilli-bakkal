-- REVIEW ONLY: not applied. Migration history/baseline and production approval required.
-- Preserve existing Store.privacyPasswordHash. This is additive forward SQL, not a baseline.
-- Do not run alongside the original two migrations: these statements overlap.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- CreateTable
CREATE TABLE "PosDevice" (
    "id" UUID NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enrolledAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "lastOfflineAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "bindingKey" TEXT,

    CONSTRAINT "PosDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosDeviceStaff" (
    "storeId" TEXT NOT NULL,
    "deviceId" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "PosDeviceStaff_pkey" PRIMARY KEY ("storeId","deviceId","userId")
);

-- CreateTable
CREATE TABLE "OfflineCredential" (
    "id" UUID NOT NULL,
    "storeId" TEXT NOT NULL,
    "deviceId" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "signingKey" TEXT NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "OfflineCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfflineReceipt" (
    "id" UUID NOT NULL,
    "storeId" TEXT NOT NULL,
    "deviceId" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "credentialId" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "envelope" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "state" TEXT NOT NULL DEFAULT 'RECEIVED',
    "saleId" TEXT,
    "reason" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "decisionNote" TEXT,

    CONSTRAINT "OfflineReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PosDevice_storeId_createdAt_idx" ON "PosDevice"("storeId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PosDevice_storeId_id_key" ON "PosDevice"("storeId", "id");

-- CreateIndex
CREATE INDEX "PosDeviceStaff_storeId_userId_idx" ON "PosDeviceStaff"("storeId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "OfflineCredential_credentialId_key" ON "OfflineCredential"("credentialId");

-- CreateIndex
CREATE INDEX "OfflineCredential_storeId_deviceId_userId_idx" ON "OfflineCredential"("storeId", "deviceId", "userId");

-- CreateIndex
CREATE INDEX "OfflineReceipt_storeId_receivedAt_idx" ON "OfflineReceipt"("storeId", "receivedAt");

-- CreateIndex
CREATE INDEX "OfflineReceipt_storeId_state_idx" ON "OfflineReceipt"("storeId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "User_storeId_id_key" ON "User"("storeId", "id");

-- AddForeignKey
ALTER TABLE "PosDevice" ADD CONSTRAINT "PosDevice_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosDeviceStaff" ADD CONSTRAINT "PosDeviceStaff_storeId_deviceId_fkey" FOREIGN KEY ("storeId", "deviceId") REFERENCES "PosDevice"("storeId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosDeviceStaff" ADD CONSTRAINT "PosDeviceStaff_storeId_userId_fkey" FOREIGN KEY ("storeId", "userId") REFERENCES "User"("storeId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfflineCredential" ADD CONSTRAINT "OfflineCredential_storeId_deviceId_fkey" FOREIGN KEY ("storeId", "deviceId") REFERENCES "PosDevice"("storeId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfflineCredential" ADD CONSTRAINT "OfflineCredential_storeId_userId_fkey" FOREIGN KEY ("storeId", "userId") REFERENCES "User"("storeId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfflineReceipt" ADD CONSTRAINT "OfflineReceipt_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfflineReceipt" ADD CONSTRAINT "OfflineReceipt_storeId_deviceId_fkey" FOREIGN KEY ("storeId", "deviceId") REFERENCES "PosDevice"("storeId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfflineReceipt" ADD CONSTRAINT "OfflineReceipt_storeId_userId_fkey" FOREIGN KEY ("storeId", "userId") REFERENCES "User"("storeId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Restore the existing cash-session migration invariant; no session rows are modified.
CREATE UNIQUE INDEX "CashSession_one_open_per_store" ON "CashSession"("storeId") WHERE "closedAt" IS NULL;
COMMIT;
