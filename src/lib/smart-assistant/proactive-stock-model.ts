import Decimal from "decimal.js";

const D = Decimal.clone({ precision: 40 });

export const PROACTIVE_MAX_LEAD_DAYS = 30;

// Undefined means no configured value; invalid input must not fall back to
// another scenario's lead time.
export function readProactiveLead(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : NaN;
  return typeof value === "string" && /^\d{1,3}$/.test(value) ? Number(value) : NaN;
}

// A dated inbound delivery is optimistically available as soon as its
// expected calendar day begins. This does not guarantee actual delivery.
export type TimedInbound = { daysUntil: string; quantity: string };

export function estimateProactiveShortage(input: {
  quantity: string;
  minimum: string;
  daily: string;
  leadTimeDays: number;
  inbounds: readonly TimedInbound[];
}) {
  try {
    const quantity = new D(input.quantity);
    const minimum = new D(input.minimum);
    const daily = new D(input.daily);
    if (
      [quantity, minimum, daily].some(value => !value.isFinite()) ||
      minimum.lt(0) || !quantity.gt(minimum) || !daily.gt(0) ||
      !Number.isSafeInteger(input.leadTimeDays) ||
      input.leadTimeDays < 1 || input.leadTimeDays > PROACTIVE_MAX_LEAD_DAYS
    ) return null;

    const lead = new D(input.leadTimeDays);
    const arrivals = input.inbounds.map(inbound => ({
      at: new D(inbound.daysUntil), quantity: new D(inbound.quantity),
    }));
    if (arrivals.some(delivery =>
      !delivery.at.isFinite() || delivery.at.lt(0) ||
      !delivery.quantity.isFinite() || !delivery.quantity.gt(0)
    )) return null;

    // Keep the timeline exact in Decimal. A signed balance is a net modeled
    // supply gap, not an assumption that stock physically goes negative.
    const beforeOrAtLead = arrivals.filter(row => row.at.lte(lead))
      .sort((a, b) => a.at.cmp(b.at));
    let position = quantity;
    let elapsed = new D(0);
    let first: Decimal | null = null;
    let firstGap: Decimal | null = null;
    let peakGap = new D(0);
    let pending = new D(0);

    function consumeUntil(at: Decimal) {
      const ending = position.minus(daily.mul(at.minus(elapsed)));
      if (ending.lt(0)) {
        const gap = ending.negated();
        if (first === null) {
          first = elapsed.plus(D.max(0, position).div(daily));
          firstGap = gap;
        }
        peakGap = D.max(peakGap, gap);
      }
      elapsed = new D(at);
      position = ending;
    }

    for (const delivery of beforeOrAtLead) {
      consumeUntil(delivery.at);
      position = position.plus(delivery.quantity);
      pending = pending.plus(delivery.quantity);
    }
    consumeUntil(lead);

    // No negative modeled supply balance before lead: no proactive stockout.
    // A delivery exactly at the instant of depletion avoids a false warning.
    const endingShortfall = D.max(0, position.negated());
    const pendingAfter = arrivals.filter(row => row.at.gt(lead))
      .reduce((sum, row) => sum.plus(row.quantity), new D(0));

    const at = first as Decimal | null;
    const initialGap = firstGap as Decimal | null;
    return {
      risk: at !== null && at.lt(lead),
      firstShortageDays: at?.toFixed(3, D.ROUND_FLOOR) ?? null,
      shortfallAtFirst: initialGap?.toFixed(3, D.ROUND_CEIL) ?? null,
      peakShortfall: peakGap.toFixed(3, D.ROUND_CEIL),
      endingShortfall: endingShortfall.toFixed(3, D.ROUND_CEIL),
      pendingInHorizon: pending.toString(),
      pendingAfterHorizon: pendingAfter.toString(),
      action: (endingShortfall.isZero() && pending.gt(0)
        ? "EXPEDITE" : "REVIEW_PURCHASE") as "EXPEDITE" | "REVIEW_PURCHASE",
    };
  } catch {
    return null;
  }
}
