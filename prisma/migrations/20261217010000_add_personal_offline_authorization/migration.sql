-- AlterTable
ALTER TABLE "PosDevice" ADD COLUMN     "bindingKey" TEXT;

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
CREATE UNIQUE INDEX "OfflineCredential_credentialId_key" ON "OfflineCredential"("credentialId");

-- CreateIndex
CREATE INDEX "OfflineCredential_storeId_deviceId_userId_idx" ON "OfflineCredential"("storeId", "deviceId", "userId");

-- CreateIndex
CREATE INDEX "OfflineReceipt_storeId_receivedAt_idx" ON "OfflineReceipt"("storeId", "receivedAt");

-- CreateIndex
CREATE INDEX "OfflineReceipt_storeId_state_idx" ON "OfflineReceipt"("storeId", "state");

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
