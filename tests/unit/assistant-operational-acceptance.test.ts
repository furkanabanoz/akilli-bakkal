import { describe, it, expect, vi, beforeEach } from "vitest";
import { operationalRecommendations } from "@/lib/smart-assistant/operational-recommendations";
import { visibleRecommendations, recommendationKey } from "@/lib/smart-assistant/preferences";
import type { Recommendation } from "@/lib/smart-assistant/recommendations";
const db = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { smartRecommendationState: db } }));
const input = () => ({ stock: { lowStock: [{ quantity: "0", product: { id: "a" } }, { quantity: "-1", product: { id: "b" } }] }, suppliers: { accounts: [{ supplierId: "s", consistent: true, overdue: "120.50" }, { supplierId: "x", consistent: false, overdue: "999" }], limited: true }, anomaly: { actual: "500", baseline: "100", days: 14 } });
describe("operational recommendations", () => {
  it("reports only verified overdue amounts", () => {
    expect(operationalRecommendations(input()).find(r => r.id === "supplier:overdue")?.impact).toBe("120.50 TL incelenen gecikmiş borç");
  });
  it("includes explicitly verified partial overdue bounds only", () => {
    const data = input();
    const partial = { ...data.suppliers.accounts[1], reconciliationVerified: true, overdue: "40" };
    data.suppliers.accounts[1] = partial;
    expect(operationalRecommendations(data).find(r => r.id === "supplier:overdue")?.impact).toBe("160.50 TL incelenen gecikmiş borç");
    partial.overdue = "Infinity";
    expect(operationalRecommendations(data).find(r => r.id === "supplier:overdue")?.impact).toBe("120.50 TL incelenen gecikmiş borç");
  });
  it("detects stock and expense signals", () => {
    const rows = operationalRecommendations(input());
    expect(rows.find(r => r.id === "stock:empty")?.priority).toBe(4);
    expect(rows.find(r => r.id === "expense:spike")?.impact).toBe("400.00 TL medyan üzeri kayıtlı gider");
  });
  it("ignores malformed and nonfinite values", () => {
    const data = input();
    data.stock.lowStock[0].quantity = "bad";
    data.stock.lowStock[1].quantity = "-Infinity";
    data.suppliers.accounts[0].overdue = "Infinity";
    data.anomaly.actual = "bad";
    expect(operationalRecommendations(data)).toEqual([]);
  });
  it("keeps evidence stable under reordered stock", () => {
    const data = input();
    const before = operationalRecommendations(data);
    data.stock.lowStock.reverse();
    expect(operationalRecommendations(data)).toEqual(before);
  });
  it("changes evidence when stock changes", () => {
    const data = input();
    const before = operationalRecommendations(data)[0].evidence;
    data.stock.lowStock[0].quantity = "1";
    expect(operationalRecommendations(data)[0].evidence).not.toBe(before);
  });
  it("rejects insufficient anomaly history", () => {
    const data = input(); data.anomaly.days = 13;
    expect(operationalRecommendations(data).some(r => r.id === "expense:spike")).toBe(false);
  });
});
describe("recommendation state", () => {
  const now = new Date("2026-12-25T12:00:00Z");
  const item: Recommendation = { id: "profit:low-margin", evidence: 42, label: "test", reason: "test", category: "test", priority: 2, method: "test", destination: "/reports" };
  const key = recommendationKey(item.id, "30");
  const show = () => visibleRecommendations("store", "user", "30", [item], now);
  beforeEach(() => db.findMany.mockReset());
  it.each(["READ", "DISMISSED", "SNOOZED"])("hides matching %s", async status => {
    db.findMany.mockResolvedValue([{ fingerprint: key, evidence: 42, status, expiresAt: new Date(+now + 1000) }]);
    expect(await show()).toEqual([]);
  });
  it("shows expired snooze", async () => {
    db.findMany.mockResolvedValue([{ fingerprint: key, evidence: 42, status: "SNOOZED", expiresAt: now }]);
    expect(await show()).toHaveLength(1);
  });
  it("keeps accepted tasks visible", async () => {
    db.findMany.mockResolvedValue([{ fingerprint: key, evidence: 42, status: "ACCEPTED" }]);
    expect((await show())[0].accepted).toBe(true);
  });
  it("reopens changed evidence", async () => {
    db.findMany.mockResolvedValue([{ fingerprint: key, evidence: 41, status: "DISMISSED" }]);
    expect(await show()).toHaveLength(1);
  });
  it("scopes lookup to store, user and period", async () => {
    db.findMany.mockResolvedValue([]); await show();
    expect(db.findMany).toHaveBeenCalledWith({ where: { storeId: "store", userId: "user", fingerprint: { in: [key] } } });
    expect(key).not.toBe(recommendationKey(item.id, "7"));
  });
});
