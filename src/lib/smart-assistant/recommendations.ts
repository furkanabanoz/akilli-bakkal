import Decimal from "decimal.js";
import { createHash } from "node:crypto";

export type Recommendation = {
  id: string; evidence: number; label: string; reason: string;
  category: string; priority: number; method: string; destination: string;
  impact?: string;
};

export function recommendationReviewGuidance(item: Recommendation) {
  const confidence = item.id === "expense:spike" ? "İstatistiksel sinyal"
    : item.id === "stock:empty" || item.id === "supplier:overdue" || item.id === "supplier:reconcile" ? "İncelenen kayıtlarla sınırlı"
      : "Kayıtlı veriye dayalı";
  const urgency = ["stock:empty", "supplier:overdue", "purchase:late", "cash:count-difference"].includes(item.id) ? "Bugün kontrol edin"
    : item.priority >= 3 ? "Yakında inceleyin" : "Planlı kontrolde inceleyin";
  return { confidence, urgency };
}

// Versioned evidence token, not a monetary amount or count.
export function evidenceToken(...values: (string | number)[]) {
  return (createHash("sha256").update(JSON.stringify(values)).digest().readUInt32BE(0) & 0x7fffffff) || 1;
}

export function financialRecommendations(input: {
  netRevenue: string; grossProfit: string; unknownCostCount: number; expenses: string | null;
}): Recommendation[] {
  if (input.unknownCostCount !== 0) return [];
  let revenue: Decimal, profit: Decimal, expenses: Decimal | null;
  try {
    revenue = new Decimal(input.netRevenue); profit = new Decimal(input.grossProfit);
    expenses = input.expenses === null ? null : new Decimal(input.expenses);
  } catch { return []; }
  if (!revenue.isFinite() || !profit.isFinite()) return [];
  const rows: Recommendation[] = [];
  const add = (id: string, label: string, reason: string, priority: number, method: string, impact?: string) => rows.push({
    id, label, reason, priority, method, impact, category: "Kârlılık", destination: "/reports",
    evidence: evidenceToken(id, revenue.toString(), profit.toString(), expenses?.toString() ?? "unknown"),
  });
  if (profit.lt(0)) add("profit:gross-loss", "Brüt zararı inceleyin", "Kayıtlı maliyetler net satış gelirini aşıyor.", 4, "Dönemin muhasebe ve tarihsel satış kayıtları; KDV hariç.", profit.abs().toFixed(2) + " TL brüt zarar");
  else {
    if (revenue.gt(0) && profit.lt(revenue.mul("0.10"))) add("profit:low-margin", "Düşük brüt marjı inceleyin", "Brüt marj %10 inceleme eşiğinin altında.", 2, "Brüt kâr / pozitif net satış geliri.", `% ${profit.div(revenue).mul(100).toFixed(2).replace(".", ",")} brüt marj`);
    if (expenses?.isFinite() && expenses.gt(profit)) add("profit:expense-pressure", "Gider baskısını inceleyin", "Kayıtlı giderler brüt kârdan yüksek.", 3, "Gider ve brüt kâr farkı; net kâr değildir.", expenses.minus(profit).toFixed(2) + " TL kayıtlı fark");
  }
  return rows;
}

export function prioritizeRecommendations(items: Recommendation[]) {
  const unique = new Map<string, Recommendation>();
  for (const item of items) {
    if (!item.id || !Number.isInteger(item.priority) || item.priority < 1 || item.priority > 4 || !Number.isInteger(item.evidence) || item.evidence <= 0 || item.evidence > 2147483647) continue;
    const old = unique.get(item.id);
    if (!old || item.priority > old.priority) unique.set(item.id, item);
  }
  if (unique.has("profit:unknown-cost")) for (const id of ["profit:gross-loss", "profit:low-margin", "profit:expense-pressure"]) unique.delete(id);
  if (unique.has("profit:gross-loss")) for (const id of ["profit:low-margin", "profit:expense-pressure"]) unique.delete(id);
  return [...unique.values()].sort((a,b) => b.priority - a.priority || a.id.localeCompare(b.id));
}
