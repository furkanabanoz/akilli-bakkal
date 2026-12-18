CREATE TABLE "Campaign" (
  "id" TEXT NOT NULL, "storeId" TEXT NOT NULL, "name" TEXT NOT NULL,
  "productId" TEXT, "categoryId" TEXT, "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL, "priority" INTEGER NOT NULL DEFAULT 0,
  "minimumQuantity" DECIMAL(12,3) NOT NULL, "maximumDiscount" DECIMAL(12,2),
  "kind" TEXT NOT NULL, "value" DECIMAL(12,2) NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Campaign_scope_check" CHECK (("productId" IS NULL) <> ("categoryId" IS NULL)),
  CONSTRAINT "Campaign_dates_check" CHECK ("endsAt" > "startsAt"),
  CONSTRAINT "Campaign_amount_check" CHECK ("minimumQuantity" > 0 AND ("maximumDiscount" IS NULL OR "maximumDiscount" > 0) AND "value" >= 0),
  CONSTRAINT "Campaign_kind_check" CHECK ("kind" IN ('PERCENT','FIXED','BUY_THREE_PAY_TWO','SECOND_ITEM_PERCENT') AND ("kind" NOT IN ('PERCENT','SECOND_ITEM_PERCENT') OR "value" <= 100)),
  CONSTRAINT "Campaign_store_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Campaign_product_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Campaign_category_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "Campaign_storeId_active_startsAt_endsAt_idx" ON "Campaign"("storeId","active","startsAt","endsAt");
