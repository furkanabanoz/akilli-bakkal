import Decimal from "decimal.js";
import { parseTurkishMoney } from "./money";

type Candidate = {
  id: string;
  critical: boolean;
  priority: number;
  net: string;
  gross: string | null;
};

export function readMoney(value: unknown) {
  return parseTurkishMoney(value);
}

export function cashAllowance(cash: string | null, reserve: Decimal | null, commitments: Decimal | null) {
  if (cash === null || reserve === null || commitments === null) return null;
  if (!reserve.isFinite() || !commitments.isFinite() ||
      reserve.lt(0) || commitments.lt(0)) return null;

  try {
    const balance = new Decimal(cash);
    if (!balance.isFinite()) return null;
    return Decimal.max(0, balance.minus(reserve).minus(commitments));
  } catch {
    return null;
  }
}

export function choosePurchaseOptions(candidates: readonly Candidate[], netLimit: Decimal | null, grossLimit: Decimal | null) {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    counts.set(candidate.id, (counts.get(candidate.id) ?? 0) + 1);
  }
  const validLimit = (limit: Decimal | null) =>
    limit === null || (limit.isFinite() && limit.gte(0));

  const invalidLimits = !validLimit(netLimit) || !validLimit(grossLimit);

  const eligible = invalidLimits ? [] : candidates.filter(row => {
    if (!row.id || !Number.isFinite(row.priority) || row.priority < 0) return false;
    if (counts.get(row.id) !== 1) return false;

    try {
      const net = new Decimal(row.net);
      if (!net.isFinite() || !net.gt(0)) return false;

      if (row.gross === null) return grossLimit === null;

      const gross = new Decimal(row.gross);
      return gross.isFinite() && gross.gte(net);
    } catch {
      return false;
    }
  });
  type Option = { ids: string[]; net: Decimal; gross: Decimal | null; critical: number; priority: number };
  const tie = (a: Option, b: Option) => a.ids.join(",").localeCompare(b.ids.join(","));
  const comparators = [
    (a: Option, b: Option) => b.critical - a.critical || a.net.cmp(b.net) || b.priority - a.priority || tie(a, b),
    (a: Option, b: Option) => b.critical - a.critical || b.priority - a.priority || a.net.cmp(b.net) || tie(a, b),
    (a: Option, b: Option) => b.critical - a.critical || b.ids.length - a.ids.length || b.priority - a.priority || a.net.cmp(b.net) || tie(a, b),
  ];
  const empty: Option = { ids: [], net: new Decimal(0), gross: new Decimal(0), critical: 0, priority: 0 };
  const options = comparators.map(compare => {
    let frontier = [empty];
    for (const row of eligible) {
      const additions: Option[] = [];
      for (const option of frontier) {
        const net = option.net.plus(row.net);
        const gross = row.gross === null ? null : option.gross?.plus(row.gross) ?? null;
        if ((netLimit !== null && net.gt(netLimit)) || (grossLimit !== null && (gross === null || gross.gt(grossLimit)))) continue;
        additions.push({ ids: [...option.ids, row.id], net, gross,
          critical: option.critical + Number(row.critical), priority: option.priority + row.priority });
      }
      frontier = [...frontier, ...additions].sort(compare);
      // Exact for small plans; bound larger searches while retaining cheap alternatives.
      if (eligible.length > 8 && frontier.length > 256) {
        const cheap = [...frontier].sort((a, b) => a.net.cmp(b.net)).slice(0, 64);
        frontier = [...new Set([...frontier.slice(0, 192), ...cheap])];
      }
    }
    return frontier.sort(compare)[0];
  });
  const [minimum, balanced, coverage] = options;
  return [
    { ...minimum, name: "Kritik ihtiyaç · düşük maliyet" },
    { ...balanced, name: "Dengeli · risk öncelikli" },
    { ...coverage, name: "Geniş kapsam · daha çok kalem" },
  ].map(option => ({ ...option, deferred: candidates.filter(row => !option.ids.includes(row.id)).map(row => row.id) }));
}
