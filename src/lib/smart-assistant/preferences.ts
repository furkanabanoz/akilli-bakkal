import "server-only";

import { prisma } from "@/lib/prisma";
import { parseNonNegativeQuantity } from "./money";
import type { overviewRecommendations } from "./engine";

export async function getAssistantSettings(storeId: string) {
  return prisma.smartAssistantSettings.findUnique({ where: { storeId } });
}

export async function getRecommendationMemory(storeId: string, userId: string) {
  return prisma.smartRecommendationState.findMany({
    where: { storeId, userId }, take: 20,
    orderBy: [{ updatedAt: "desc" }, { fingerprint: "asc" }],
    select: { fingerprint: true, evidence: true, status: true, expiresAt: true, updatedAt: true },
  });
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
