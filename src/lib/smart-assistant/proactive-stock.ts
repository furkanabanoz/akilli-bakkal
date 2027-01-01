import "server-only";

import Decimal from "decimal.js";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getProductsDemand } from "./demand-query";
import { DAY_MS, addCalendarDays, istanbulDateKey, istanbulDayStart, parseCalendarDay } from "./time";
import { estimateProactiveShortage, PROACTIVE_MAX_LEAD_DAYS, type TimedInbound } from "./proactive-stock-model";

const screenDays = 30;
export const PROACTIVE_STOCK_LIMIT = 40;

type RiskRow = {
  id: string;
  name: string;
  unit: string;
  quantity: string;
  minimum: string;
  daily: string;
  method: string;
  quality: "HIGH" | "MEDIUM";
  covered: number;
  observed: number;
  firstShortageDays: string;
  shortfallAtFirst: string;
  peakShortfall: string;
  endingShortfall: string;
  pendingInHorizon: string;
  pendingAfterHorizon: string;
  action: "EXPEDITE" | "REVIEW_PURCHASE";
};

type Exclusions = {
  invalidHistory: number;
  insufficientHistory: number;
  noPositiveDemand: number;
  lowConfidence: number;
  uncertainReceipts: number;
};

export type ProactiveStockResult = {
  status: "READY" | "LEAD_REQUIRED" | "LEAD_OUT_OF_RANGE";
  leadTimeDays: number | null;
  limit: number;
  screenDays: number;
  eligible: number;
  evaluated: number;
  checked: number;
  excluded: Exclusions;
  rows: RiskRow[];
};

type ScreenRow = {
  id: string;
  name: string;
  unit: string;
  quantity: string;
  minimum: string;
  eligible: bigint;
};

function emptyReview(status: ProactiveStockResult["status"], leadTimeDays: number | null): ProactiveStockResult {
  return {
    status, leadTimeDays, limit: PROACTIVE_STOCK_LIMIT, screenDays,
    eligible: 0, evaluated: 0, checked: 0, rows: [],
    excluded: {
      invalidHistory: 0, insufficientHistory: 0, noPositiveDemand: 0,
      lowConfidence: 0, uncertainReceipts: 0,
    },
  };
}

// Explicitly invoked on demand. The SQL screen uses recent gross quantities
// ONLY to determine which 40 products to model; all final risks require
// independently validated stock and net-demand history. Not a whole-catalog
// forecast, allocation of purchase budget, or an order-creation API.
export async function getProactiveStockRisks(
  storeId: string,
  leadTimeDays: number | undefined,
  now: Date,
): Promise<ProactiveStockResult> {
  if (leadTimeDays === undefined) return emptyReview("LEAD_REQUIRED", null);
  if (!Number.isSafeInteger(leadTimeDays) || leadTimeDays < 1 || leadTimeDays > PROACTIVE_MAX_LEAD_DAYS) {
    return emptyReview("LEAD_OUT_OF_RANGE", Number.isSafeInteger(leadTimeDays) ? leadTimeDays : null);
  }
  if (!Number.isFinite(+now)) throw new Error("INVALID_PROACTIVE_STOCK_TIME");

  const today = istanbulDateKey(now);
  const endOfScreen = istanbulDayStart(today);
  const startOfScreen = istanbulDayStart(addCalendarDays(today, -screenDays));

  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const result = emptyReview("READY", leadTimeDays);
    const screen = await tx.$queryRaw<ScreenRow[]>`
      WITH recent AS (
        SELECT p.id, SUM(i.quantity) AS gross
        FROM "Sale" s
        JOIN "SaleItem" i ON i."saleId" = s.id
        JOIN "Product" p ON p.id = i."productId" AND p."storeId" = s."storeId"
        JOIN "Inventory" inv ON inv."productId" = p.id AND inv."storeId" = p."storeId"
        WHERE s."storeId" = ${storeId}
          AND s.status <> 'VOIDED'
          AND s."createdAt" >= ${startOfScreen}
          AND s."createdAt" < ${endOfScreen}
          AND p.active AND p."createdAt" <= ${now}
          AND i.unit = p.unit AND i.quantity > 0 AND i.quantity <> 'NaN'::numeric
          AND p."minStock" >= 0 AND p."minStock" <> 'NaN'::numeric
          AND inv.quantity > p."minStock" AND inv.quantity <> 'NaN'::numeric
        GROUP BY p.id
      )
      SELECT p.id, p.name, p.unit::text AS unit, inv.quantity::text AS quantity,
        p."minStock"::text AS minimum, COUNT(*) OVER () AS eligible
      FROM recent
      JOIN "Product" p ON p.id = recent.id AND p."storeId" = ${storeId}
      JOIN "Inventory" inv ON inv."productId" = p.id AND inv."storeId" = p."storeId"
      ORDER BY recent.gross / NULLIF(inv.quantity, 0) DESC, p.id ASC
      LIMIT ${PROACTIVE_STOCK_LIMIT}
    `;
    result.eligible = Number(screen[0]?.eligible ?? 0);
    result.evaluated = screen.length;
    if (!screen.length) return result;

    const ids = screen.map(row => row.id);
    const demands = await getProductsDemand(storeId, ids, now, tx);
    const pending = await tx.procurementOrderLine.findMany({
      where: {
        productId: { in: ids },
        order: { storeId, status: { in: ["APPROVED", "PARTIAL"] } },
      },
      select: {
        productId: true, unit: true, quantity: true, received: true,
        order: {
          select: {
            createdAt: true, approvedAt: true, expectedAt: true,
            supplier: { select: { storeId: true } },
          },
        },
      },
    });
    const byProduct = new Map<string, typeof pending>();
    for (const line of pending) {
      const group = byProduct.get(line.productId);
      if (group) group.push(line);
      else byProduct.set(line.productId, [line]);
    }

    for (const row of screen) {
      const demand = demands.get(row.id);
      if (!demand || demand.integrity === "INVALID" ||
        !demand.product.inventory?.quantity.eq(row.quantity) ||
        demand.product.unit !== row.unit) {
        result.excluded.invalidHistory++;
        continue;
      }
      if (demand.integrity !== "VERIFIED" || demand.covered < 21 || !demand.forecast) {
        result.excluded.insufficientHistory++;
        continue;
      }
      const daily = new Decimal(demand.forecast.daily);
      if (!daily.isFinite() || !daily.gt(0)) {
        result.excluded.noPositiveDemand++;
        continue;
      }
      // This bundle is compatible with an older forecast implementation,
      // but lack of independent quality evidence must never admit a risk.
      const evidence = (demand.forecast as typeof demand.forecast & { evidence?: { quality?: string } }).evidence;
      const quality = evidence?.quality;
      if (quality !== "HIGH" && quality !== "MEDIUM") {
        result.excluded.lowConfidence++;
        continue;
      }

      let uncertain = false;
      const inbounds: TimedInbound[] = [];
      for (const line of byProduct.get(row.id) ?? []) {
        if (!line.quantity.isFinite() || !line.received.isFinite() ||
          !line.quantity.gt(0) || line.received.lt(0) || line.received.gt(line.quantity) ||
          line.unit !== row.unit ||
          (row.unit === "PIECE" && (!line.quantity.isInteger() || !line.received.isInteger())) ||
          line.order.supplier.storeId !== storeId) {
          uncertain = true;
          break;
        }
        const remaining = line.quantity.minus(line.received);
        if (remaining.isZero()) continue;
        const date = line.order.expectedAt;
        const dateKey = date && Number.isFinite(+date) ? date.toISOString().slice(0, 10) : null;
        const calendarDate = dateKey ? parseCalendarDay(dateKey) : null;
        if (!date || !dateKey || !calendarDate || +calendarDate !== +date ||
          dateKey < today || !line.order.approvedAt ||
          +line.order.approvedAt > +now || +line.order.createdAt > +line.order.approvedAt) {
          // Overdue, undated, malformed or unconfirmed supply could still
          // arrive. It is not safe to turn that uncertainty into a new order.
          uncertain = true;
          break;
        }
        const time = new Decimal(Math.max(0, +istanbulDayStart(dateKey) - +now))
          .div(DAY_MS).toDecimalPlaces(12, Decimal.ROUND_FLOOR);
        inbounds.push({ daysUntil: time.toString(), quantity: remaining.toString() });
      }
      if (uncertain) {
        result.excluded.uncertainReceipts++;
        continue;
      }

      const risk = estimateProactiveShortage({
        quantity: row.quantity, minimum: row.minimum,
        daily: daily.toString(), leadTimeDays, inbounds,
      });
      if (!risk) {
        result.excluded.invalidHistory++;
        continue;
      }
      result.checked++;
      if (!risk.risk || risk.firstShortageDays === null || risk.shortfallAtFirst === null) continue;

      result.rows.push({
        id: row.id, name: row.name, unit: row.unit,
        quantity: row.quantity, minimum: row.minimum,
        daily: daily.toString(), method: demand.forecast.method, quality,
        covered: demand.covered, observed: demand.observed,
        firstShortageDays: risk.firstShortageDays,
        shortfallAtFirst: risk.shortfallAtFirst,
        peakShortfall: risk.peakShortfall,
        endingShortfall: risk.endingShortfall,
        pendingInHorizon: risk.pendingInHorizon,
        pendingAfterHorizon: risk.pendingAfterHorizon,
        action: risk.action,
      });
    }

    result.rows.sort((a, b) => new Decimal(a.firstShortageDays).cmp(b.firstShortageDays) || a.id.localeCompare(b.id));
    return result;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
}
