import "server-only";

import { prisma } from "@/lib/prisma";
import { parseNonNegativeQuantity } from "./money";
import type { overviewRecommendations } from "./engine";
import { parseRecommendationDecisionSnapshot, recommendationDecisionEvent } from "./recommendation-history";

export async function getAssistantSettings(storeId: string) {
  return prisma.smartAssistantSettings.findUnique({ where: { storeId } });
}

export async function getRecommendationMemory(storeId: string, userId: string) {
  const [states, events] = await prisma.$transaction([
    prisma.smartRecommendationState.findMany({
      where: { storeId, userId }, take: 20,
      orderBy: [{ updatedAt: "desc" }, { fingerprint: "asc" }],
      select: { fingerprint: true, status: true, updatedAt: true },
    }),
    prisma.auditEvent.findMany({
      where: { storeId, actorUserId: userId, action: recommendationDecisionEvent }, take: 20,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, createdAt: true, details: true },
    }),
  ], { isolationLevel: "RepeatableRead" });
  const history = events.flatMap(event => {
    const snapshot = parseRecommendationDecisionSnapshot(event.details);
    return snapshot ? [{
      key: event.id, updatedAt: event.createdAt, fingerprint: snapshot.fingerprint, status: snapshot.status, snapshot,
    }] : [];
  });
  const recorded = new Set(history.map(item => item.fingerprint));
  const legacy = states.filter(state => !recorded.has(state.fingerprint)).map(state => ({
    ...state, key: state.fingerprint, snapshot: null,
  }));
  return [...history, ...legacy].sort((a, b) => +b.updatedAt - +a.updatedAt).slice(0, 20);
}
export async function visibleRecommendations(
  storeId: string,
  userId: string,
  period: string,
  recommendations: ReturnType<typeof overviewRecommendations>,
  now: Date,
) {
  if (!recommendations.length) return [];
  const states = await prisma.smartRecommendationState.findMany({
    where: { storeId, userId, fingerprint: { in: recommendations.map(item => recommendationKey(item.id, period)) } },
  });
  return recommendations.flatMap(item => {
    const state = states.find(row => row.fingerprint === recommendationKey(item.id, period) && row.evidence === item.evidence);
    if (state?.status === "READ" || state?.status === "DISMISSED" || (state?.status === "SNOOZED" && state.expiresAt && +state.expiresAt > +now)) return [];
    return [{ ...item, read: false, accepted: state?.status === "ACCEPTED" }];
  });
}

export function recommendationKey(id: string, period: string) {
  return id === "cash:count-difference" || id.startsWith("profit:") ? `${id}:${period}` : id;
}

export function parseSupplyPolicy(lead: FormDataEntryValue | undefined | null, safety: FormDataEntryValue | undefined | null) {
  const leadTimeDays = typeof lead === "string" && /^\d{1,3}$/.test(lead) && Number(lead) <= 365 ? Number(lead) : undefined;
  const safetyStock = parseNonNegativeQuantity(safety)?.toString();
  return { leadTimeDays, safetyStock };
}
