-- CreateEnum
CREATE TYPE "StockMovementReason" AS ENUM ('DAMAGED', 'EXPIRED', 'WASTE', 'COUNT_CORRECTION', 'OTHER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockMovementType" ADD VALUE 'MANUAL_IN';
ALTER TYPE "StockMovementType" ADD VALUE 'MANUAL_OUT';

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "reason" "StockMovementReason",
ADD COLUMN     "saleId" TEXT,
ADD COLUMN     "stockAfter" DECIMAL(12,3),
ADD COLUMN     "stockBefore" DECIMAL(12,3),
ADD COLUMN     "userId" TEXT;

-- CreateIndex
CREATE INDEX "StockMovement_userId_createdAt_idx" ON "StockMovement"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "StockMovement_saleId_idx" ON "StockMovement"("saleId");

-- CreateIndex
CREATE INDEX "StockMovement_type_createdAt_idx" ON "StockMovement"("type", "createdAt");

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
