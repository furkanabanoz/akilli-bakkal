import Decimal from "decimal.js";

type ProductPeriod = {
  id: string;
  salesQuantity: { toString(): string };
  salesNet: { toString(): string };
  salesCost: { toString(): string };
  returnProfit: { toString(): string };
  salesUnit: string | null;
  unknownCostCount: number;
};

export function profitBridge(before: readonly ProductPeriod[], after: readonly ProductPeriod[], bookedDelta: Decimal) {
  const left = new Map(before.map(row => [row.id, row]));
  const right = new Map(after.map(row => [row.id, row]));
  const result = { volume: new Decimal(0), price: new Decimal(0), cost: new Decimal(0), returns: new Decimal(0) };
  for (const id of new Set([...left.keys(), ...right.keys()])) {
    const previous = left.get(id);
    const current = right.get(id);
    if (previous?.unknownCostCount || current?.unknownCostCount) continue;

    const oldQuantity = new Decimal(previous?.salesQuantity.toString() ?? 0);
    const newQuantity = new Decimal(current?.salesQuantity.toString() ?? 0);
    const oldNet = new Decimal(previous?.salesNet.toString() ?? 0);
    const newNet = new Decimal(current?.salesNet.toString() ?? 0);
    const oldCost = new Decimal(previous?.salesCost.toString() ?? 0);
    const newCost = new Decimal(current?.salesCost.toString() ?? 0);
    result.returns = result.returns.plus(current?.returnProfit.toString() ?? 0).minus(previous?.returnProfit.toString() ?? 0);
    if (oldQuantity.gt(0) && newQuantity.gt(0) && previous?.salesUnit && previous.salesUnit === current?.salesUnit) {
      const oldUnitPrice = oldNet.div(oldQuantity);
      const oldUnitCost = oldCost.div(oldQuantity);
      result.volume = result.volume.plus(newQuantity.minus(oldQuantity).mul(oldUnitPrice.minus(oldUnitCost)));
      result.price = result.price.plus(newNet.minus(newQuantity.mul(oldUnitPrice)));
      result.cost = result.cost.plus(newQuantity.mul(oldUnitCost).minus(newCost));
    } else if (oldQuantity.isZero() || newQuantity.isZero()) {
      result.volume = result.volume.plus(newNet.minus(newCost)).minus(oldNet.minus(oldCost));
    }
  }
  const rounded = {
    volume: result.volume.toDecimalPlaces(2), price: result.price.toDecimalPlaces(2),
    cost: result.cost.toDecimalPlaces(2), returns: result.returns.toDecimalPlaces(2),
  };
  const residual = bookedDelta.minus(rounded.volume).minus(rounded.price).minus(rounded.cost).minus(rounded.returns);
  return { ...rounded, residual };
}
