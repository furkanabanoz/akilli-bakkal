import Decimal from "decimal.js";

type ScenarioInput = {
  operating: { low: string; value: string; high: string } | null;
  available: Decimal | null;
  outgoing: Decimal;
  incoming: Decimal | null;
  projectedExpense: Decimal | null;
  incomplete: boolean;
};

export function combineCashFlowScenario(input: ScenarioInput) {
  const { operating, available, outgoing, incoming, projectedExpense, incomplete } = input;
  if (incomplete || operating === null || available === null || incoming === null || projectedExpense === null) return null;
  if (!available.isFinite() || [outgoing, incoming, projectedExpense].some(value => !value.isFinite() || value.lt(0))) return null;
  const bands = [operating.low, operating.value, operating.high].map(value => {
    try { return new Decimal(value); } catch { return new Decimal(NaN); }
  });
  if (bands.some(value => !value.isFinite()) || bands[0].gt(bands[1]) || bands[1].gt(bands[2])) return null;
  const committed = available.minus(outgoing).minus(projectedExpense);
  return {
    low: committed.plus(operating.low),
    base: committed.plus(operating.value).plus(incoming.div(2)),
    high: committed.plus(operating.high).plus(incoming),
  };
}
