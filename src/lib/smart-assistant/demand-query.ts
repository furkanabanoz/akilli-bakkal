import "server-only";

import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";
import { istanbulDateKey } from "./time";
import { estimateDemand, stockedDays } from "./demand";

const dayMs = 86_400_000;
const movementLimit = 12_000;

export async function getProductDemand(storeId: string, productId: string, now: Date) {
  const { to } = assistantPeriod("30", now);
  const from = new Date(+to - 90 * dayMs);
  return prisma.$transaction(async tx => {
    const product = await tx.product.findFirst({
      where: { id: productId, storeId, active: true },
      select: { name: true, unit: true, createdAt: true, inventory: { select: { quantity: true } } },
    });
    if (!product) return null;
    const select = { createdAt: true, stockBefore: true, stockAfter: true, quantityChange: true } as const;
    const where = { storeId, productId };
    const anchor = await tx.stockMovement.findFirst({
      where: { ...where, createdAt: { lt: from } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], select,
    });
    const history = await tx.stockMovement.findMany({
      where: { ...where, createdAt: { gte: from, lt: now } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: movementLimit + 1, select,
    });
    const opening = anchor?.stockAfter ?? history[0]?.stockBefore;
    if (opening == null || history.length > movementLimit) return null;
    const last = history.at(-1)?.stockAfter ?? anchor?.stockAfter;
    if (last == null || !product.inventory?.quantity.eq(last)) return null;
    // Without an earlier anchor, start only on the first full day after a known movement.
    const firstReliableDay = anchor ? +from : +from + (Math.floor((+history[0].createdAt - +from) / dayMs) + 1) * dayMs;
    const beginning = Math.max(firstReliableDay, +from + Math.ceil((+product.createdAt - +from) / dayMs) * dayMs);
    const days = stockedDays(+from, +now, opening.toString(), history.map(row => ({
      at: +row.createdAt, before: row.stockBefore?.toString() ?? null, after: row.stockAfter?.toString() ?? null, delta: row.quantityChange.toString(),
    })));
    if (!days) return null;
    const covered = [...days].filter(day => day >= beginning && day < +to);
    if (covered.length < 21) return { product, covered: covered.length, observed: Math.max(0, (+to - beginning) / dayMs), forecast: null };
    const sales = await tx.$queryRaw<{ day: string; quantity: string; incompatible: boolean }[]>`
      SELECT to_char(s."createdAt" + interval '3 hours', 'YYYY-MM-DD') AS day,
        SUM(i.quantity - COALESCE(r.quantity, 0))::text AS quantity,
        BOOL_OR(i.unit::text <> ${product.unit} OR i.quantity < COALESCE(r.quantity, 0)) AS incompatible
      FROM "SaleItem" i JOIN "Sale" s ON s.id=i."saleId"
      LEFT JOIN LATERAL (
        SELECT SUM(ri.quantity) AS quantity
        FROM "SaleReturnItem" ri JOIN "SaleReturn" sr ON sr.id=ri."returnId"
        WHERE ri."saleItemId"=i.id AND sr."saleId"=s.id AND sr."storeId"=${storeId} AND sr."createdAt" < ${now}
      ) r ON true
      WHERE i."productId"=${productId} AND s."storeId"=${storeId} AND s.status <> 'VOIDED'
        AND s."createdAt" >= ${new Date(beginning)} AND s."createdAt" < ${to}
      GROUP BY 1
    `;
    const byDay = new Map(sales.map(day => [day.day, day.quantity]));
    const forecast = sales.some(day => day.incompatible) ? null : estimateDemand(
      covered.map(day => byDay.get(istanbulDateKey(new Date(day))) ?? "0"),
      product.unit === "PIECE",
    );
    return { product, covered: covered.length, observed: (+to - beginning) / dayMs, forecast };
  }, { isolationLevel: "RepeatableRead" });
}
