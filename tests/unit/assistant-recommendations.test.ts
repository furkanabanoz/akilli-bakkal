import { describe, it, expect, vi } from "vitest";
import { financialRecommendations, prioritizeRecommendations, evidenceToken } from "../../src/lib/smart-assistant/recommendations";
const db = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { smartRecommendationState: db } }));
import { visibleRecommendations, recommendationKey } from "../../src/lib/smart-assistant/preferences";
const base = { netRevenue: "1000", grossProfit: "200", unknownCostCount: 0, expenses: "100" };
const loss = financialRecommendations({ ...base, grossProfit: "-50" })[0];
describe("Recommendation rules", () => {
  it("healthy", () => expect(financialRecommendations(base)).toEqual([]));
  it("loss", () => expect(loss).toMatchObject({ priority: 4, impact: "50.00 TL brüt zarar" }));
  it("unknown cost", () => expect(financialRecommendations({ ...base, unknownCostCount: 1 })).toEqual([]));
  it("invalid", () => expect(financialRecommendations({ ...base, grossProfit: "NaN" })).toEqual([]));
  it("margin", () => expect(financialRecommendations({ ...base, grossProfit: "50", expenses: "0" })[0].id).toBe("profit:low-margin"));
  it("expense", () => expect(financialRecommendations({ ...base, expenses: "300" })[0].id).toBe("profit:expense-pressure"));
  it("duplicate", () => expect(prioritizeRecommendations([loss, loss])).toEqual([loss]));
  it("conflict", () => expect(prioritizeRecommendations([loss, {...loss, id: "profit:unknown-cost"}]).map(x => x.id)).toEqual(["profit:unknown-cost"]));
  it("evidence changes", () => expect(evidenceToken("50")).not.toBe(evidenceToken("51")));
  it("period", () => expect(recommendationKey(loss.id,"7")).not.toBe(recommendationKey(loss.id,"30")));
  it.each(["READ", "DISMISSED"])("hides %s", async status => {
    db.findMany.mockResolvedValue([{ fingerprint: recommendationKey(loss.id,"7"), evidence: loss.evidence, status }]);
    expect(await visibleRecommendations("s","u","7",[loss],new Date())).toEqual([]);
  });
  it("changed evidence resurfaces", async () => {
    db.findMany.mockResolvedValue([{ fingerprint: recommendationKey(loss.id,"7"), evidence: 0, status: "READ" }]);
    expect(await visibleRecommendations("s","u","7",[loss],new Date())).toHaveLength(1);
  });
});
