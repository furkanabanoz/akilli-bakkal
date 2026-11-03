-- AlterTable
ALTER TABLE "SaleItem" ADD COLUMN     "unit" "ProductUnit" NOT NULL DEFAULT 'PIECE',
ADD COLUMN     "vatRate" DECIMAL(5,2) NOT NULL DEFAULT 0;
