import Decimal from "decimal.js";

const D = Decimal.clone({ precision: 40 });

type StockDecisionInput = {
  quantity: string;
  minimum: string;
  dailyDemand: string | null;
  pendingInHorizon: string;
  leadTimeDays?: number;
  safetyStock?: string;
  unit: string;
};

function nonNegative(raw: string) {
  const value = new D(raw);
  if (!value.isFinite() || value.lt(0)) {
    throw new Error("INVALID_STOCK_DECISION_DATA");
  }
  return value;
}

export function calculateStockDecision(input: StockDecisionInput) {
  try {
    const quantity = nonNegative(input.quantity);
    const minimum = nonNegative(input.minimum);
    const pending = nonNegative(input.pendingInHorizon);
    const daily = input.dailyDemand === null
      ? null : nonNegative(input.dailyDemand);

    const lead = input.leadTimeDays;
    if (lead !== undefined &&
        (!Number.isInteger(lead) || lead < 0 || lead > 365)) {
      return null;
    }

    const safety = input.safetyStock === undefined
      ? null : nonNegative(input.safetyStock);

    const cover = daily?.gt(0) ? quantity.div(daily) : null;
    const position = quantity.plus(pending);
    const target = daily !== null && lead !== undefined && safety !== null
      ? D.max(minimum, daily.mul(lead).plus(safety))
      : null;

    const required = target === null ? null
      : D.max(0, target.minus(position))
        .toDecimalPlaces(input.unit === "PIECE" ? 0 : 3, D.ROUND_CEIL);

    return {
      dailyDemand: daily?.toString() ?? null,
      coverDays: cover?.toDecimalPlaces(3).toString() ?? null,
      stockPosition: position.toString(),
      targetStock: target?.toString() ?? null,
      recommendedQuantity: required !== null && required.lt("100000000")
        ? required.toString() : null,
      belowMinimum: quantity.lt(minimum),
      outOfStock: quantity.isZero(),
      critical: quantity.isZero() ||
        (cover !== null && lead !== undefined && cover.lte(lead)),
      pendingCoversTarget: target !== null &&
        pending.gt(0) && quantity.lt(target) && position.gte(target),
    };
  } catch {
    return null;
  }
}
