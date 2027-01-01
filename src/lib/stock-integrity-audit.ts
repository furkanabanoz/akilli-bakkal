import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export const STOCK_AUDIT_PREVIEW_LIMIT = 25;

type ProductFinding = {
  id: string;
  name: string;
  active: boolean;
  quantity: string;
  movements: string;
  difference: string;
};

type CoverageRow = {
  products: bigint;
  checked: bigint;
  missingInventory: bigint;
  noHistory: bigint;
  incompleteHistory: bigint;
  unanchored: bigint;
  mismatches: bigint;
  findings: ProductFinding[];
};

type MovementFinding = {
  total: bigint;
  id: string;
  productId: string;
  name: string;
  createdAt: Date;
  before: Prisma.Decimal;
  change: Prisma.Decimal;
  after: Prisma.Decimal;
};

type ScopeRow = {
  movements: bigint;
  inventories: bigint;
};

export async function getStockIntegrityAudit(tx: Prisma.TransactionClient, storeId: string) {
  // A sum starting from zero is meaningful only with a unique earliest
  // snapshot explicitly starting at zero and internally complete snapshots.
  // Do not invent an opening balance for older or ambiguous histories, nor
  // infer ordering by UUID when PostgreSQL timestamps tie in a transaction.
  const [coverage] = await tx.$queryRaw<CoverageRow[]>`
    WITH scoped_movements AS (
      SELECT m."productId", m."createdAt", m."quantityChange", m."stockBefore", m."stockAfter",
        MIN(m."createdAt") OVER (PARTITION BY m."productId") AS first_at
      FROM "StockMovement" m
      JOIN "Product" p ON p.id = m."productId" AND p."storeId" = m."storeId"
      WHERE m."storeId" = ${storeId}
    ), rollup AS (
      SELECT "productId", SUM("quantityChange") AS quantity,
        BOOL_AND("stockBefore" IS NOT NULL AND "stockAfter" IS NOT NULL
          AND "stockBefore" + "quantityChange" = "stockAfter") AS complete,
        COUNT(*) FILTER (WHERE "createdAt" = first_at) AS first_count,
        MIN("stockBefore") FILTER (WHERE "createdAt" = first_at) AS first_before
      FROM scoped_movements
      GROUP BY "productId"
    ), classified AS (
      SELECT p.id, p.name, p.active, i.quantity AS quantity,
        r.quantity AS movements, i.quantity - r.quantity AS difference,
        CASE
          WHEN i.id IS NULL THEN 'MISSING_INVENTORY'
          WHEN r."productId" IS NULL THEN 'NO_HISTORY'
          WHEN NOT r.complete THEN 'INCOMPLETE_HISTORY'
          WHEN r.first_count <> 1 OR r.first_before IS DISTINCT FROM 0::numeric THEN 'UNANCHORED'
          ELSE 'CHECKED'
        END AS status
      FROM "Product" p
      LEFT JOIN "Inventory" i ON i."productId" = p.id AND i."storeId" = p."storeId"
      LEFT JOIN rollup r ON r."productId" = p.id
      WHERE p."storeId" = ${storeId}
    ), preview AS (
      SELECT id, name, active, quantity, movements, difference
      FROM classified
      WHERE status = 'CHECKED' AND difference <> 0
      ORDER BY ABS(difference) DESC, id
      LIMIT ${STOCK_AUDIT_PREVIEW_LIMIT}
    )
    SELECT COUNT(*) AS products,
      COUNT(*) FILTER (WHERE status = 'CHECKED') AS checked,
      COUNT(*) FILTER (WHERE status = 'MISSING_INVENTORY') AS "missingInventory",
      COUNT(*) FILTER (WHERE status = 'NO_HISTORY') AS "noHistory",
      COUNT(*) FILTER (WHERE status = 'INCOMPLETE_HISTORY') AS "incompleteHistory",
      COUNT(*) FILTER (WHERE status = 'UNANCHORED') AS unanchored,
      COUNT(*) FILTER (WHERE status = 'CHECKED' AND difference <> 0) AS mismatches,
      COALESCE((SELECT JSONB_AGG(JSONB_BUILD_OBJECT(
        'id', id, 'name', name, 'active', active, 'quantity', quantity::text,
        'movements', movements::text, 'difference', difference::text
      ) ORDER BY ABS(difference) DESC, id) FROM preview), '[]'::jsonb) AS findings
    FROM classified
  `;

  const invalidMovements = await tx.$queryRaw<MovementFinding[]>`
    SELECT m.id, m."productId", p.name, m."createdAt",
      m."stockBefore" AS before, m."quantityChange" AS change, m."stockAfter" AS after,
      COUNT(*) OVER () AS total
    FROM "StockMovement" m
    JOIN "Product" p ON p.id = m."productId" AND p."storeId" = m."storeId"
    WHERE m."storeId" = ${storeId}
      AND m."stockBefore" IS NOT NULL AND m."stockAfter" IS NOT NULL
      AND m."stockBefore" + m."quantityChange" <> m."stockAfter"
    ORDER BY m."createdAt" DESC, m.id
    LIMIT ${STOCK_AUDIT_PREVIEW_LIMIT}
  `;

  // Report only outbound references from this store; never attach other
  // stores' product data. Historical/inbound corruption is not inferred.
  const [scope] = await tx.$queryRaw<ScopeRow[]>`
    SELECT
      (SELECT COUNT(*) FROM "StockMovement" m LEFT JOIN "Product" p ON p.id = m."productId"
        WHERE m."storeId" = ${storeId} AND p."storeId" IS DISTINCT FROM m."storeId") AS movements,
      (SELECT COUNT(*) FROM "Inventory" i LEFT JOIN "Product" p ON p.id = i."productId"
        WHERE i."storeId" = ${storeId} AND p."storeId" IS DISTINCT FROM i."storeId") AS inventories
  `;

  return {
    coverage: {
      products: Number(coverage.products), checked: Number(coverage.checked),
      missingInventory: Number(coverage.missingInventory), noHistory: Number(coverage.noHistory),
      incompleteHistory: Number(coverage.incompleteHistory), unanchored: Number(coverage.unanchored),
    },
    balances: { rows: coverage.findings, total: Number(coverage.mismatches) },
    movements: { rows: invalidMovements, total: Number(invalidMovements[0]?.total ?? 0) },
    scope: { movements: Number(scope.movements), inventories: Number(scope.inventories) },
  };
}

export async function loadStockIntegrityAudit(storeId: string) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return getStockIntegrityAudit(tx, storeId);
  }, { isolationLevel: "RepeatableRead", timeout: 15_000 });
}
