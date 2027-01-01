import Decimal from "decimal.js";
import type { getInventoryInsights } from "@/lib/inventory-insights-query";
import type { getProductsDemand } from "./demand-query";
import { selectDemandSource } from "./demand-source";
import { calculateStockDecision } from "./stock-decision";

type Row = Awaited<ReturnType<typeof getInventoryInsights>>["rows"][number];
type Demand = Awaited<ReturnType<typeof getProductsDemand>> extends
  Map<string, infer T> ? T : never;

export function resolveProductDecision(
  row: Row,
  demand: Demand | null,
  policy: { leadTimeDays?: number; safetyStock?: string },
) {
  const quantity = row.product.inventory?.quantity;
  const consistent = Boolean(
    demand &&
    demand.product.id === row.product.id &&
    demand.product.unit === row.product.unit &&
    quantity != null &&
    demand.product.inventory?.quantity != null &&
    quantity.eq(demand.product.inventory.quantity.toString()) &&
    !row.sales.invalid &&
    row.insight !== null
  );

  const source = selectDemandSource({
    forecastDaily: demand?.forecast?.daily ?? null,
    forecastQuality: demand?.forecast?.evidence.quality ?? null,
    recordedDaily: demand?.integrity === "INSUFFICIENT" &&
      demand.missingMovementHistory
      ? row.insight?.daily30 ?? null
      : null,
    historyDays: row.historyDays,
    coveredDays: demand?.covered ?? 0,
    integrity: consistent
      ? demand?.integrity ?? "INVALID"
      : "INVALID",
  });

  const decision = consistent && quantity != null &&
    source.daily !== null
    ? calculateStockDecision({
        quantity: quantity.toString(),
        minimum: row.product.minStock.toString(),
        dailyDemand: source.daily,
        pendingInHorizon: row.pendingInHorizon,
        leadTimeDays: policy.leadTimeDays,
        safetyStock: policy.safetyStock,
        unit: row.product.unit,
      })
    : null;

  const proposed = decision?.recommendedQuantity;
  const purchaseQuantity = proposed != null &&
    new Decimal(proposed).gt(0) ? proposed : null;

  return {
    source,
    decision,
    purchaseQuantity,
    consistent,
  };
}
