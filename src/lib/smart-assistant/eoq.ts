import Decimal from "decimal.js";

export const replenishmentAssumptions = {
  orderCost: "100",
  annualHoldingRate: "0.20",
  serviceLevel: 95,
  serviceFactor: "1.645",
} as const;

export function estimateReplenishment(input: {
  dailyDemand: string;
  dailyStandardDeviation: string;
  unitCost: string | null;
  leadTimeDays?: number;
  piece: boolean;
}) {
  const { orderCost, annualHoldingRate, serviceFactor } = replenishmentAssumptions;
  const dailyDemand = new Decimal(input.dailyDemand);
  const sigma = new Decimal(input.dailyStandardDeviation);
  const cost = input.unitCost === null ? null : new Decimal(input.unitCost);
  const digits = input.piece ? 0 : 3;
  const round = (quantity: Decimal) => quantity.toDecimalPlaces(digits, Decimal.ROUND_CEIL).toString();
  const leadTime = input.leadTimeDays;

  const economicOrder = dailyDemand.isFinite() && dailyDemand.gt(0) && cost?.isFinite() && cost.gt(0)
    ? round(dailyDemand.mul(365).mul(2).mul(orderCost).div(cost.mul(annualHoldingRate)).sqrt())
    : null;
  const safetyStock = leadTime !== undefined && Number.isInteger(leadTime) && leadTime > 0 &&
    sigma.isFinite() && sigma.gte(0)
    ? round(sigma.mul(new Decimal(leadTime).sqrt()).mul(serviceFactor))
    : null;

  return { economicOrder, safetyStock };
}
