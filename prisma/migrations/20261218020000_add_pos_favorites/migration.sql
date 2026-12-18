CREATE TABLE "PosFavoriteSet" (
    "storeId" TEXT NOT NULL,
    "productIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PosFavoriteSet_pkey" PRIMARY KEY ("storeId"),
    CONSTRAINT "PosFavoriteSet_storeId_fkey" FOREIGN KEY ("storeId")
        REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
