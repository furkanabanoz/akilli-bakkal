import "server-only";

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { assistantPeriod } from "./conversation";
import { istanbulDateKey } from "./time";
import { estimateDemand, stockedDays } from "./demand";

const dayMs = 86_400_000;
const movementLimit = 12_000;
const batchLimit = 50;

type Movement = {
  productId: string;
  createdAt: Date;
  stockBefore: Prisma.Decimal | null;
  stockAfter: Prisma.Decimal | null;
  quantityChange: Prisma.Decimal;
};

type DailySale = {
  productId: string;
  day: string;
  quantity: string;
  incompatible: boolean;
};

function groupByProduct<T extends { productId: string }>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.productId);
    if (group) group.push(row);
    else groups.set(row.productId, [row]);
  }
  return groups;
}

export async function getProductsDemand(
  storeId: string,
  productIds: readonly string[],
  now: Date,
  transaction?: import("@/generated/prisma/client").Prisma.TransactionClient,
) {
  const ids = [...new Set(productIds)];
  if (ids.length > batchLimit || !Number.isFinite(+now)) {
    throw new Error("INVALID_DEMAND_BATCH");
  }

  const read = async (
    tx: import("@/generated/prisma/client").Prisma.TransactionClient,
  ) => {
    const { to } = assistantPeriod("30", now);
    const from = new Date(+to - 90 * dayMs);

    const products = await tx.product.findMany({
      where: { id: { in: ids }, storeId, active: true },
      select: {
        id: true, name: true, unit: true, createdAt: true,
        inventory: { select: { quantity: true } },
      },
    });

    type Result = {
      product: (typeof products)[number];
      integrity: "VERIFIED" | "INSUFFICIENT" | "INVALID";
      missingMovementHistory: boolean;
      covered: number;
      observed: number;
      forecast: ReturnType<typeof estimateDemand>;
    };

    const results = new Map<string, Result>();
    if (!products.length) return results;

    const activeIds = Prisma.join(products.map(p => p.id));

    const anchors = await tx.$queryRaw<Movement[]>`
      SELECT m."productId", m."createdAt", m."stockBefore",
        m."stockAfter", m."quantityChange"
      FROM "Product" p
      CROSS JOIN LATERAL (
        SELECT "productId", "createdAt", "stockBefore",
          "stockAfter", "quantityChange"
        FROM "StockMovement"
        WHERE "storeId" = ${storeId}
          AND "productId" = p.id
          AND "createdAt" < ${from}
        ORDER BY "createdAt" DESC, id DESC
        LIMIT 1
      ) m
      WHERE p."storeId" = ${storeId}
        AND p.id IN (${activeIds})
    `;

    const movements = await tx.$queryRaw<Movement[]>`
      SELECT m."productId", m."createdAt", m."stockBefore",
        m."stockAfter", m."quantityChange"
      FROM "Product" p
      CROSS JOIN LATERAL (
        SELECT "productId", "createdAt", "stockBefore",
          "stockAfter", "quantityChange", id
        FROM "StockMovement"
        WHERE "storeId" = ${storeId}
          AND "productId" = p.id
          AND "createdAt" >= ${from}
          AND "createdAt" <= ${now}
        ORDER BY "createdAt", id
        LIMIT ${movementLimit + 1}
      ) m
      WHERE p."storeId" = ${storeId}
        AND p.id IN (${activeIds})
      ORDER BY m."productId", m."createdAt", m.id
    `;

    const sales = await tx.$queryRaw<DailySale[]>`
      SELECT i."productId",
        to_char(s."createdAt" + interval '3 hours', 'YYYY-MM-DD') AS day,
        SUM(i.quantity - COALESCE(r.quantity, 0))::text AS quantity,
        BOOL_OR(
          i.unit <> p.unit OR i.quantity < COALESCE(r.quantity, 0)
          OR i.quantity < 0 OR COALESCE(r.invalid, false)
        ) AS incompatible
      FROM "SaleItem" i
      JOIN "Sale" s ON s.id = i."saleId"
      JOIN "Product" p ON p.id = i."productId"
        AND p."storeId" = ${storeId}
      LEFT JOIN LATERAL (
        SELECT SUM(ri.quantity) AS quantity,
          BOOL_OR(
            ri.quantity < 0 OR
            sr."saleId" <> s.id OR
            sr."storeId" <> s."storeId" OR
            sr."createdAt" < s."createdAt"
          ) AS invalid
        FROM "SaleReturnItem" ri
        JOIN "SaleReturn" sr ON sr.id = ri."returnId"
        WHERE ri."saleItemId" = i.id
          AND sr."createdAt" <= ${now}
      ) r ON true
      WHERE i."productId" IN (${activeIds})
        AND s."storeId" = ${storeId}
        AND s.status <> 'VOIDED'
        AND s."createdAt" >= ${from}
        AND s."createdAt" <= ${now}
      GROUP BY i."productId", day
    `;

    const anchorMap = new Map(anchors.map(a => [a.productId, a]));
    const movementMap = groupByProduct(movements);
    const salesMap = groupByProduct(sales);
    const validationEnd = +from +
      (Math.floor((+now - +from) / dayMs) + 1) * dayMs;

    for (const product of products) {
      const anchor = anchorMap.get(product.id);
      const history = movementMap.get(product.id) ?? [];
      const unavailable = (
        integrity: "INSUFFICIENT" | "INVALID",
        missingMovementHistory = false,
      ) => {
        results.set(product.id, {
          product, integrity, missingMovementHistory,
          covered: 0, observed: 0, forecast: null,
        });
      };

      const allSales = salesMap.get(product.id) ?? [];
      const quantity = product.inventory?.quantity;

      if (
        quantity == null ||
        !quantity.isFinite() ||
        quantity.lt(0) ||
        allSales.some(row => row.incompatible)
      ) {
        unavailable("INVALID");
        continue;
      }

      if (history.length > movementLimit) {
        unavailable("INVALID");
        continue;
      }

      if (!anchor && !history.length) {
        unavailable("INSUFFICIENT", true);
        continue;
      }

      if (anchor && (
        anchor.stockBefore == null ||
        anchor.stockAfter == null ||
        !anchor.stockBefore.isFinite() ||
        !anchor.stockAfter.isFinite() ||
        !anchor.quantityChange.isFinite() ||
        anchor.stockBefore.lt(0) ||
        anchor.stockAfter.lt(0) ||
        !anchor.stockBefore.plus(anchor.quantityChange)
          .eq(anchor.stockAfter)
      )) {
        unavailable("INVALID");
        continue;
      }

      const opening = anchor
        ? anchor.stockAfter : history[0]?.stockBefore;
      const last = history.length
        ? history.at(-1)?.stockAfter : anchor?.stockAfter;

      if (opening == null || last == null ||
          !product.inventory?.quantity.eq(last)) {
        unavailable("INVALID");
        continue;
      }

      const firstReliableDay = anchor ? +from :
        +from + (Math.floor(
          (+history[0].createdAt - +from) / dayMs
        ) + 1) * dayMs;

      const beginning = Math.max(
        firstReliableDay,
        +from + Math.ceil(
          (+product.createdAt - +from) / dayMs
        ) * dayMs,
      );

      const days = stockedDays(
        +from, validationEnd, opening.toString(),
        history.map(row => ({
          at: +row.createdAt,
          before: row.stockBefore?.toString() ?? null,
          after: row.stockAfter?.toString() ?? null,
          delta: row.quantityChange.toString(),
        })),
      );
      if (!days) {
        unavailable("INVALID");
        continue;
      }

      const covered = [...days].filter(
        day => day >= beginning && day < +to
      );

      const beginningKey = istanbulDateKey(new Date(beginning));
      const endingKey = istanbulDateKey(to);
      const productSales = allSales.filter(
        row => row.day >= beginningKey &&
          row.day < endingKey
      );
      const byDay = new Map(
        productSales.map(row => [row.day, row.quantity])
      );

      const forecast = covered.length < 21
        ? null
        : estimateDemand(
            covered.map(day =>
              byDay.get(istanbulDateKey(new Date(day))) ?? "0"
            ),
            product.unit === "PIECE",
          );

      results.set(product.id, {
        product,
        integrity: covered.length < 21
          ? "INSUFFICIENT" : "VERIFIED",
        missingMovementHistory: false,
        covered: covered.length,
        observed: Math.max(0, (+to - beginning) / dayMs),
        forecast,
      });
    }

    return results;
  };

  return transaction
    ? read(transaction)
    : prisma.$transaction(read, {
        isolationLevel: "RepeatableRead",
      });
}

export async function getProductDemand(
  storeId: string,
  productId: string,
  now: Date,
) {
  const results = await getProductsDemand(storeId, [productId], now);
  const result = results.get(productId);
  if (!result || result.integrity === "INVALID" ||
      (result.integrity === "INSUFFICIENT" &&
       result.observed === 0)) return null;
  return result;
}
