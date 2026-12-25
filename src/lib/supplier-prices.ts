import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type SupplierPrice = {
  productId: string;
  supplierId: string;
  supplierName: string;
  invoiceNumber: string | null;
  recordedAt: Date;
  netUnitCost: string;
  costChanged: boolean;
  previousNetUnitCost: string | null;
  costChangeAmount: string | null;
  costChangePercent: string | null;
  vatRate: string | null;
};

export async function getSupplierPrices(storeId: string, productIds: readonly string[], since?: Date, asOf = new Date()) {
  if (!Number.isFinite(+asOf) ||
      (since && (!Number.isFinite(+since) || +since > +asOf))) {
    throw new Error("INVALID_SUPPLIER_PRICE_PERIOD");
  }
  if (!productIds.length) return [];
  return prisma.$queryRaw<SupplierPrice[]>`
    WITH prices AS (
      SELECT p.id AS "productId", supplier.id AS "supplierId", supplier.name AS "supplierName",
        purchase."invoiceNumber", purchase."createdAt" AS "recordedAt",
        item."netAmount" / item.quantity AS cost,
        CASE WHEN item."vatRate" = p."vatRate" AND item."vatRate" BETWEEN 0 AND 100
          THEN item."vatRate"::text END AS "vatRate",
        LAG(item."netAmount" / item.quantity) OVER by_supplier AS previous_cost,
        ROW_NUMBER() OVER (PARTITION BY p.id, supplier.id ORDER BY purchase."createdAt" DESC, item.id DESC) AS position
      FROM "PurchaseItem" item
      JOIN "Purchase" purchase ON purchase.id = item."purchaseId"
      JOIN "Supplier" supplier ON supplier.id = purchase."supplierId" AND supplier."storeId" = ${storeId}
      JOIN "Product" p ON p.id = item."productId" AND p."storeId" = ${storeId}
      WHERE p.id IN (${Prisma.join(productIds)}) AND purchase."storeId" = ${storeId}
        AND item.unit = p.unit AND item."netAmount" >= 0 AND item.quantity > 0
        AND purchase."createdAt" <= ${asOf}
        ${since ? Prisma.sql`AND supplier.active` : Prisma.empty}
      WINDOW by_supplier AS (PARTITION BY p.id, supplier.id ORDER BY purchase."createdAt", item.id)
    )
    SELECT "productId", "supplierId", "supplierName", "invoiceNumber", "recordedAt", "vatRate",
           round(cost, 6)::text AS "netUnitCost",
           round(previous_cost, 6)::text AS "previousNetUnitCost",
           round(cost - previous_cost, 6)::text AS "costChangeAmount",
           CASE WHEN previous_cost > 0
             THEN round((cost - previous_cost) * 100 / previous_cost, 4)::text
           END AS "costChangePercent",
           COALESCE(cost > previous_cost, false) AS "costChanged"
    FROM prices WHERE position = 1
      ${since ? Prisma.sql`AND "recordedAt" >= ${since}` : Prisma.empty}
    ORDER BY "productId", cost, "supplierId"
  `;
}
