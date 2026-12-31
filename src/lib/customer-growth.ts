import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export const growthSegments = [
  ["all", "Tüm müşteriler"],
  ["regular", "Düzenli"],
  ["new", "Yeni"],
  ["occasional", "Ara sıra gelen"],
  ["cooling", "Geri kazanılabilir"],
  ["inactive", "Uzun süredir gelmeyen"],
  ["none", "Alışverişi olmayan"],
] as const;
export type GrowthSegment = (typeof growthSegments)[number][0];
type CustomerSegment = Exclude<GrowthSegment, "all">;
type GrowthRow = {
  id: string; name: string; customerGroup: string | null;
  segment: CustomerSegment; lastPurchase: Date | null;
  receipts90: number; net90: Prisma.Decimal;
};
type GrowthCounts = Record<GrowthSegment, number>;
type Result = GrowthRow & GrowthCounts & { filteredCount: number; actualPage: number };
const DAY = 86_400_000;
export const GROWTH_PAGE_SIZE = 25;

export function parseGrowthSegment(value: unknown): GrowthSegment {
  return growthSegments.find(([key]) => key === value)?.[0] ?? "all";
}

/** Retained purchases, not collections or accounting revenue. Partial refunds
 * follow the original receipt; fully returned/void receipts do not count. */
export async function loadCustomerGrowth(storeId: string, input: { segment: GrowthSegment; query: string; page: number }, now = new Date()) {
  const cutoff30 = new Date(now.getTime() - 30 * DAY);
  const cutoff90 = new Date(now.getTime() - 90 * DAY);
  const page = Number.isSafeInteger(input.page) ? Math.min(1_000_000, Math.max(1, input.page)) : 1;
  const query = input.query.trim().slice(0, 100);
  const result = await prisma.$queryRaw<Result[]>`
    WITH activity AS (
      SELECT s."customerId" AS id,
        MIN(s."createdAt") AS first_purchase, MAX(s."createdAt") AS last_purchase,
        COUNT(*) FILTER (WHERE s."createdAt" >= ${cutoff90})::int AS receipts90,
        COALESCE(SUM(GREATEST(0, s.total - COALESCE(r.amount, 0))) FILTER (WHERE s."createdAt" >= ${cutoff90}), 0) AS net90
      FROM "Sale" s
      JOIN "Customer" c ON c.id=s."customerId" AND c."storeId"=s."storeId" AND c.active
      LEFT JOIN LATERAL (
        SELECT SUM(sr.total) AS amount FROM "SaleReturn" sr
        WHERE sr."saleId"=s.id AND sr."storeId"=s."storeId" AND sr.type='RETURN' AND sr."createdAt"<=${now}
          AND s."createdAt">=${cutoff90}
      ) r ON true
      WHERE s."storeId"=${storeId} AND s."createdAt"<=${now} AND s.status IN ('COMPLETED', 'PARTIALLY_RETURNED')
      GROUP BY s."customerId"
    ), classified AS (
      SELECT c.id, c.name, c."customerGroup", a.last_purchase AS "lastPurchase",
        COALESCE(a.receipts90,0) AS receipts90, COALESCE(a.net90,0) AS net90,
        CASE WHEN a.last_purchase IS NULL THEN 'none'
          WHEN a.last_purchase < ${cutoff90} THEN 'inactive'
          WHEN a.last_purchase < ${cutoff30} THEN 'cooling'
          WHEN a.receipts90 >= 3 THEN 'regular'
          WHEN a.first_purchase >= ${cutoff30} AND a.receipts90 = 1 THEN 'new'
          ELSE 'occasional' END AS segment
      FROM "Customer" c LEFT JOIN activity a ON a.id=c.id
      WHERE c."storeId"=${storeId} AND c.active
        AND (${query}='' OR position(lower(${query}) in lower(c.name))>0 OR position(${query} in COALESCE(c.phone,''))>0
          OR position(lower(${query}) in lower(COALESCE(c."customerGroup",'')))>0)
    ), counts AS (
      SELECT COUNT(*)::int AS "all",
        COUNT(*) FILTER (WHERE segment='regular')::int AS regular,
        COUNT(*) FILTER (WHERE segment='new')::int AS new,
        COUNT(*) FILTER (WHERE segment='occasional')::int AS occasional,
        COUNT(*) FILTER (WHERE segment='cooling')::int AS cooling,
        COUNT(*) FILTER (WHERE segment='inactive')::int AS inactive,
        COUNT(*) FILTER (WHERE segment='none')::int AS none
      FROM classified
    ), filtered AS (
      SELECT * FROM classified WHERE ${input.segment}='all' OR segment=${input.segment}
    ), meta AS (
      SELECT COUNT(*)::int AS "filteredCount",
        LEAST(${page}::int, GREATEST(1, CEIL(COUNT(*)::numeric / ${GROWTH_PAGE_SIZE})::int)) AS "actualPage" FROM filtered
    )
    SELECT counts.*, meta.*, p.* FROM counts CROSS JOIN meta
    LEFT JOIN LATERAL (
      SELECT * FROM filtered ORDER BY "lastPurchase" DESC NULLS LAST, id
      OFFSET (SELECT ("actualPage"-1)*${GROWTH_PAGE_SIZE} FROM meta) LIMIT ${GROWTH_PAGE_SIZE}
    ) p ON true
    ORDER BY p."lastPurchase" DESC NULLS LAST, p.id
  `;
  const meta = result[0];
  const counts = Object.fromEntries(growthSegments.map(([key]) => [key, meta?.[key] ?? 0])) as GrowthCounts;
  return { counts, page: meta?.actualPage ?? 1, total: meta?.filteredCount ?? 0,
    rows: result.filter(row => row.id !== null).map(({ id, name, customerGroup, segment, lastPurchase, receipts90, net90 }) =>
      ({ id, name, customerGroup, segment, lastPurchase, receipts90, net90 })) };
}

/** A customer's top products by number of retained receipts (not incomparable
 * kg/piece quantities). Products that were fully returned are excluded. */
export async function loadCustomerPreferences(storeId: string, customerId: string, now = new Date()) {
  const cutoff = new Date(now.getTime() - 90 * DAY);
  return prisma.$queryRaw<{ id: string; name: string; receipts: number }[]>`
    SELECT p.id, p.name, COUNT(DISTINCT s.id)::int AS receipts
    FROM "Sale" s JOIN "Customer" c ON c.id=s."customerId" AND c."storeId"=s."storeId" AND c.active
    JOIN "SaleItem" i ON i."saleId"=s.id
    JOIN "Product" p ON p.id=i."productId" AND p."storeId"=s."storeId" AND p.active
    LEFT JOIN LATERAL (
      SELECT SUM(ri.quantity) AS quantity FROM "SaleReturnItem" ri
      JOIN "SaleReturn" r ON r.id=ri."returnId" AND r."storeId"=s."storeId" AND r."saleId"=s.id
      WHERE ri."saleItemId"=i.id AND r.type='RETURN' AND r."createdAt"<=${now}
    ) refunds ON true
    WHERE s."storeId"=${storeId} AND c.id=${customerId} AND s.status IN ('COMPLETED','PARTIALLY_RETURNED')
      AND s."createdAt">=${cutoff} AND s."createdAt"<=${now} AND i.quantity>COALESCE(refunds.quantity,0)
    GROUP BY p.id,p.name ORDER BY receipts DESC,p.id LIMIT 8
  `;
}
