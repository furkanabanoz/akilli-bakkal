export const recommendationDecisionEvent = "SMART_ASSISTANT_RECOMMENDATION_DECIDED";

export const assistantAnalysisQueryKeys = [
  "calendar", "memory", "hold", "forecast", "margin", "sales", "expense", "baskets", "ageing", "obligations",
  "portfolio", "demand", "stockQuery", "catalog", "catalogFilter", "campaigns", "liquidity", "capital",
  "product", "price", "cost", "volume", "riskWatch", "watchLead",
] as const;

type Status = "READ" | "ACCEPTED" | "SNOOZED" | "DISMISSED";

export function isRecommendationStatus(value: unknown): value is Status {
  return value === "READ" || value === "ACCEPTED" || value === "SNOOZED" || value === "DISMISSED";
}

export function readRecommendationDecision(form: FormData, now: Date) {
  const status = form.get("status");
  if (!isRecommendationStatus(status)) return null;
  const days = form.get("snoozeDays") ?? "1";
  if (status === "SNOOZED" && days !== "1" && days !== "3" && days !== "7") return null;
  const note = status === "DISMISSED" ? form.get("dismissalReason") : null;
  if (note !== null && (typeof note !== "string" || note.length > 240)) return null;
  return {
    status,
    expiresAt: status === "SNOOZED" ? new Date(+now + Number(days) * 86_400_000) : null,
    dismissalReason: note?.trim() || null,
  };
}

const knownTitles: Readonly<Record<string, string>> = {
  "stock:threshold": "Stok seviyelerini kontrol edin",
  "stock:empty": "Stoksuz ürünleri kontrol edin",
  "purchase:late": "Beklenen teslimatları doğrulayın",
  "cash:count-difference": "Kasa kapanışlarını inceleyin",
  "supplier:overdue": "Gecikmiş tedarikçi ödemelerini inceleyin",
  "supplier:upcoming": "Yaklaşan tedarikçi ödemelerini planlayın",
  "supplier:reconcile": "Tedarikçi bakiyelerini belgelerle uzlaştırın",
  "customer:credit-limit": "Veresiye limitini aşan hesapları inceleyin",
  "customer:overdue": "Gecikmiş müşteri alacaklarını inceleyin",
  "expense:spike": "Olağandışı gider artışını inceleyin",
  "profit:unknown-cost": "Eksik maliyetleri inceleyin",
  "profit:gross-loss": "Brüt zararı inceleyin",
  "profit:low-margin": "Düşük brüt marjı inceleyin",
  "profit:expense-pressure": "Gider baskısını inceleyin",
};

export function recommendationTitle(fingerprint: string) {
  return knownTitles[fingerprint.split(":").slice(0, 2).join(":")] ?? "Asistan önerisi";
}

export type RecommendationDecisionSnapshot = {
  fingerprint: string;
  status: Status;
  title: string;
  reason: string;
  impact: string | null;
  dismissalReason: string | null;
  evidence?: number;
  range?: { from: number; to: number };
};

export function parseRecommendationDecisionSnapshot(details: string | null): RecommendationDecisionSnapshot | null {
  if (details === null) return null;
  try {
    const data: Partial<RecommendationDecisionSnapshot> | null = JSON.parse(details);
    if (!data || typeof data.fingerprint !== "string" || !isRecommendationStatus(data.status)
      || typeof data.title !== "string" || typeof data.reason !== "string"
      || (data.impact !== null && typeof data.impact !== "string")
      || (data.dismissalReason !== null && typeof data.dismissalReason !== "string")) return null;
    return {
      fingerprint: data.fingerprint, status: data.status, title: data.title, reason: data.reason,
      impact: data.impact, dismissalReason: data.dismissalReason,
      ...(Number.isInteger(data.evidence) ? { evidence: data.evidence } : {}),
      ...(data.range && Number.isFinite(data.range.from) && Number.isFinite(data.range.to) && data.range.from <= data.range.to
        ? { range: data.range } : {}),
    };
  } catch {
    return null;
  }
}

export function compareRecommendationObservation(
  past: Pick<RecommendationDecisionSnapshot, "fingerprint" | "evidence" | "range">,
  period: string,
  currentRange: { from: Date; to: Date },
  currentEvidence: number | undefined,
  verifiedClear: boolean,
) {
  const savedPeriod = past.fingerprint.split(":")[2];
  if (savedPeriod && (savedPeriod !== period || !past.range || past.range.from !== +currentRange.from || past.range.to > +currentRange.to)) {
    return "different-scope";
  }
  if (currentEvidence === undefined) return verifiedClear ? "resolved" : "unverified";
  if (past.evidence === undefined) return "observed";
  return past.evidence === currentEvidence ? "same-evidence" : "changed-evidence";
}
