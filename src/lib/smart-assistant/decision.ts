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
  const shortlist = candidates.slice(0, 8);
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    counts.set(candidate.id, (counts.get(candidate.id) ?? 0) + 1);
  }
  const validLimit = (limit: Decimal | null) =>
    limit === null || (limit.isFinite() && limit.gte(0));

  const invalidLimits = !validLimit(netLimit) || !validLimit(grossLimit);

  const eligible = invalidLimits ? [] : shortlist.filter(row => {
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
  const options = [];
  for (let mask = 0; mask < 2 ** eligible.length; mask += 1) {
    const lines = eligible.filter((_, index) => (mask & (1 << index)) !== 0);
    const net = lines.reduce((total, row) => total.plus(row.net), new Decimal(0));
    const gross = lines.some(row => row.gross === null) ? null
      : lines.reduce((total, row) => total.plus(row.gross!), new Decimal(0));
    if (!invalidLimits && ((netLimit !== null && net.gt(netLimit)) || (grossLimit !== null && (gross === null || gross.gt(grossLimit))))) continue;
    options.push({ ids: lines.map(row => row.id), net, gross, critical: lines.filter(row => row.critical).length,
      priority: lines.reduce((total, row) => total + row.priority, 0) });
  }
  const key = (ids: string[]) => ids.join(",");
  const [minimum] = [...options].sort((a, b) => b.critical - a.critical || a.net.cmp(b.net) || b.priority - a.priority || key(a.ids).localeCompare(key(b.ids)));
  const [balanced] = [...options].sort((a, b) => b.critical - a.critical || b.priority - a.priority || a.net.cmp(b.net) || key(a.ids).localeCompare(key(b.ids)));
  const [coverage] = [...options].sort((a, b) => b.critical - a.critical || b.ids.length - a.ids.length || b.priority - a.priority || a.net.cmp(b.net) || key(a.ids).localeCompare(key(b.ids)));
  return [
    { ...minimum, name: "Kritik ihtiyaç · düşük maliyet" },
    { ...balanced, name: "Dengeli · risk öncelikli" },
    { ...coverage, name: "Geniş kapsam · daha çok kalem" },
  ].map(option => ({ ...option, deferred: shortlist.filter(row => !option.ids.includes(row.id)).map(row => row.id) }));
}
