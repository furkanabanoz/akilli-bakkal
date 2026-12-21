import Decimal from "decimal.js";

const D = Decimal.clone({ precision: 40 });
type Input = {
  quantity: string; minStock: string; inventoryValue: string | null; unit: string;
  sold7: string; sold30: string; sold60: string; sold90: string; historyDays: number;
  leadTimeDays?: number; safetyStock?: string; pendingOrderQuantity?: string;
};

function value(raw: string) {
  const result = new D(raw);
  if (!result.isFinite() || result.isNegative()) throw new Error("INVENTORY_INSIGHT_INVALID_DATA");
  return result;
}

export function inventoryInsight(input: Input) {
  const quantity = value(input.quantity), minimum = value(input.minStock);
  const sold = [input.sold7, input.sold30, input.sold60, input.sold90].map(value);
  if (!Number.isInteger(input.historyDays) || input.historyDays < 0 || sold.some((amount, index) => index > 0 && amount.lt(sold[index - 1]))) throw new Error("INVENTORY_INSIGHT_INVALID_DATA");
  const historyDays = input.historyDays;
  const daily30 = historyDays >= 30 ? sold[1].div(30) : null;
  const coverDays = daily30?.gt(0) ? quantity.div(daily30).toDecimalPlaces(1).toString() : null;
  const dormantDays = historyDays >= 90 && sold[3].isZero() ? 90 : historyDays >= 60 && sold[2].isZero() ? 60 : historyDays >= 30 && sold[1].isZero() ? 30 : null;
  let recommendedQuantity: string | null = null;
  let stockPosition: string | null = null;
  let targetStock: string | null = null;
  let recommendationReason = "MISSING_SUPPLY_DATA";
  if (daily30 === null) recommendationReason = "INSUFFICIENT_HISTORY";
  else if (input.leadTimeDays !== undefined && input.safetyStock !== undefined && input.pendingOrderQuantity !== undefined) {
    if (!Number.isInteger(input.leadTimeDays) || input.leadTimeDays < 0 || input.leadTimeDays > 3650) throw new Error("INVENTORY_INSIGHT_INVALID_DATA");
    const target = D.max(minimum, daily30.mul(input.leadTimeDays).plus(value(input.safetyStock)));
    const position = quantity.plus(value(input.pendingOrderQuantity));
    stockPosition = position.toString();
    targetStock = target.toDecimalPlaces(3, D.ROUND_CEIL).toString();
    recommendedQuantity = D.max(0, target.minus(position))
      .toDecimalPlaces(input.unit === "PIECE" ? 0 : 3, D.ROUND_CEIL).toString();
    recommendationReason = daily30.isZero() ? "MINIMUM_STOCK_ONLY" : "DEMAND_AND_SUPPLY";
  }
  return {
    daily30: daily30?.toDecimalPlaces(6).toString() ?? null, coverDays, dormantDays,
    minimumShortfall: D.max(0, minimum.minus(quantity)).toString(),
    inventoryValue: input.inventoryValue === null ? null : value(input.inventoryValue).toString(),
    recommendedQuantity, recommendationReason, stockPosition, targetStock,
  };
}
