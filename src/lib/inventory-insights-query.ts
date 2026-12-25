import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { inventoryInsight } from "@/lib/inventory-insights";

type SalesWindow = { productId: string; sold7: string; sold30: string; sold60: string; sold90: string; invalid: boolean };

export async function getInventoryInsights(db: PrismaClient | Prisma.TransactionClient, storeId: string, input: {
  q?: string; categoryId?: string; productIds?: readonly string[]; page: number; pageSize?: number; leadTimeDays?: number; safetyStock?: string;
}, now = new Date()) {
  const pageSize = input.pageSize ?? 50;
  const products = await db.product.findMany({ where: { storeId, active: true,
    ...(input.productIds ? { id: { in: [...input.productIds] } } : {}),
    ...(input.categoryId ? { categoryId: input.categoryId } : {}),
    ...(input.q ? { OR: [{ name: { contains: input.q, mode: "insensitive" } }, { barcodes: { some: { storeId, barcode: input.q } } }] } : {}),
  }, include: { inventory: true, category: { select: { name: true } } }, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (input.page - 1) * pageSize, take: pageSize + 1 });
  const visible = products.slice(0, pageSize);
  const pending = visible.length ? await db.procurementOrderLine.findMany({
    where: { productId: { in: visible.map(product => product.id) },
      order: { storeId, status: { in: ["APPROVED", "PARTIAL"] } } },
    select: { productId: true, unit: true, quantity: true, received: true, order: { select: { expectedAt: true } } },
  }) : [];
  const firstSale = await db.sale.aggregate({ where: { storeId, status: { not: "VOIDED" }, createdAt: { lte: now } }, _min: { createdAt: true } });
  const stats = visible.length ? await db.$queryRaw<SalesWindow[]>`
    WITH clock AS (SELECT ${now}::timestamptz AS moment), bounds AS (
      SELECT moment AT TIME ZONE 'UTC' AS ending,
        ((date_trunc('day', moment AT TIME ZONE 'Europe/Istanbul') - interval '6 days') AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'UTC' AS start7,
        ((date_trunc('day', moment AT TIME ZONE 'Europe/Istanbul') - interval '29 days') AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'UTC' AS start30,
        ((date_trunc('day', moment AT TIME ZONE 'Europe/Istanbul') - interval '59 days') AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'UTC' AS start60,
        ((date_trunc('day', moment AT TIME ZONE 'Europe/Istanbul') - interval '89 days') AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'UTC' AS start90
      FROM clock
    ), net AS (
      SELECT item."productId", sale."createdAt", item.quantity - COALESCE((
        SELECT SUM(return_item.quantity) FROM "SaleReturnItem" return_item
        JOIN "SaleReturn" return_header ON return_header.id = return_item."returnId"
        WHERE return_item."saleItemId" = item.id AND return_header."storeId" = ${storeId}
          AND return_header."createdAt" <= bounds.ending
      ), 0) AS quantity
      FROM "SaleItem" item JOIN "Sale" sale ON sale.id = item."saleId" CROSS JOIN bounds
      WHERE sale."storeId" = ${storeId} AND sale.status <> 'VOIDED'
        AND item."productId" IN (${Prisma.join(visible.map(product => product.id))})
        AND sale."createdAt" >= bounds.start90 AND sale."createdAt" <= bounds.ending
    )
    SELECT net."productId",
      COALESCE(SUM(net.quantity) FILTER (WHERE net."createdAt" >= bounds.start7), 0)::text AS "sold7",
      COALESCE(SUM(net.quantity) FILTER (WHERE net."createdAt" >= bounds.start30), 0)::text AS "sold30",
      COALESCE(SUM(net.quantity) FILTER (WHERE net."createdAt" >= bounds.start60), 0)::text AS "sold60",
      SUM(net.quantity)::text AS "sold90", BOOL_OR(net.quantity < 0) AS invalid
    FROM net CROSS JOIN bounds GROUP BY net."productId"
  ` : [];
  return { hasNext: products.length > pageSize, rows: visible.map(product => {
    const sales = stats.find(row => row.productId === product.id) ?? { sold7: "0", sold30: "0", sold60: "0", sold90: "0", invalid: false };
    const since = Math.max(product.createdAt.getTime(), firstSale._min.createdAt?.getTime() ?? now.getTime());
    const historyDays = Math.max(0, Math.floor((now.getTime() - since) / 86_400_000));
    let insight: ReturnType<typeof inventoryInsight> | null = null;
    const pendingLines = pending.filter(line => line.productId === product.id && line.unit === product.unit && line.quantity.gt(line.received));
    const pendingQuantity = pendingLines.reduce((sum, line) => sum.plus(line.quantity.minus(line.received)), new Prisma.Decimal(0));
    const today = new Date(now.getTime() + 10_800_000).toISOString().slice(0, 10);
    const horizon = Date.parse(today + "T00:00:00Z") + (input.leadTimeDays ?? 0) * 86_400_000;
    const inHorizon = pendingLines.reduce((sum, line) => line.order.expectedAt &&
      line.order.expectedAt.getTime() >= Date.parse(today + "T00:00:00Z") && line.order.expectedAt.getTime() <= horizon
      ? sum.plus(line.quantity.minus(line.received)) : sum, new Prisma.Decimal(0));
    try { if (!sales.invalid && product.inventory) insight = inventoryInsight({ ...sales, historyDays, unit: product.unit, quantity: product.inventory.quantity.toString(), minStock: product.minStock.toString(), inventoryValue: product.inventory.inventoryValue?.toString() ?? null, leadTimeDays: input.leadTimeDays, safetyStock: input.safetyStock, pendingOrderQuantity: inHorizon.toString() }); }
    catch { /* Surface inconsistent data for review, never silently clamp return quantities. */ }
    return { product, sales, historyDays, insight, pendingQuantity: pendingQuantity.toString(), pendingInHorizon: inHorizon.toString() };
  }) };
}
