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

-- CreateIndex
CREATE INDEX "PosDevice_storeId_createdAt_idx" ON "PosDevice"("storeId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PosDevice_storeId_id_key" ON "PosDevice"("storeId", "id");

-- CreateIndex
CREATE INDEX "PosDeviceStaff_storeId_userId_idx" ON "PosDeviceStaff"("storeId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "User_storeId_id_key" ON "User"("storeId", "id");

-- AddForeignKey
ALTER TABLE "PosDevice" ADD CONSTRAINT "PosDevice_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosDeviceStaff" ADD CONSTRAINT "PosDeviceStaff_storeId_deviceId_fkey" FOREIGN KEY ("storeId", "deviceId") REFERENCES "PosDevice"("storeId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosDeviceStaff" ADD CONSTRAINT "PosDeviceStaff_storeId_userId_fkey" FOREIGN KEY ("storeId", "userId") REFERENCES "User"("storeId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

