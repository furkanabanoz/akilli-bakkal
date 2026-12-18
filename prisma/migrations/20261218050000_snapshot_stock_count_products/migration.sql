-- Preserve document identity without rewriting existing count rows.
-- Historical unknown values remain NULL and require explicit recount before approval.
ALTER TABLE "StockCountLine" ADD COLUMN "productNameSnapshot" TEXT;
ALTER TABLE "StockCountLine" ADD COLUMN "unitSnapshot" "ProductUnit";
