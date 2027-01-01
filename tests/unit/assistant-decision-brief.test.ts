import { describe, expect, it } from "vitest";
import { buildDecisionBrief } from "../../src/lib/smart-assistant/decision-brief";
import type { Recommendation } from "../../src/lib/smart-assistant/recommendations";

const base = { available: "1000", outgoing: "100", expense: "200", reserve: "100", payablesIncomplete: false, rules: [], visibleIds: [] };
const risk = (id: string, priority: number): Recommendation => ({ id, priority, evidence: 1, label: id, reason: "kayıt", category: "test", method: "test", destination: "/products" });
describe("Daily decision brief", () => {
  it("prioritizes a liquidity gap before ordinary or critical tasks", () => {
    const rows = buildDecisionBrief({ ...base, available: "250", rules: [risk("stock:empty", 4)], visibleIds: ["stock:empty"] });
    expect(rows.map(row => row.id)).toEqual(["brief:liquidity-gap", "stock:empty"]);
    expect(rows[0].detail).toContain("150,00 TL");
  });
  it("does not let affordable upcoming payments obscure an unresolved stockout", () => {
    const rows = buildDecisionBrief({ ...base, rules: [risk("stock:empty", 3), risk("supplier:upcoming", 3)], visibleIds: ["supplier:upcoming"] });
    expect(rows.map(row => row.id)).toEqual(["stock:empty", "brief:payment-plan"]);
    expect(rows[0].detail).toContain("Görev listesinde gizli");
  });
  it("does not declare safety when cash or expenses are unknown", () => {
    const rows = buildDecisionBrief({ ...base, available: null, expense: null, payablesIncomplete: true, outgoing: "0" });
    expect(rows[0]).toMatchObject({ kind: "Eksik veri" });
    expect(rows[0].detail).toContain("kasa/banka tabanı, tedarikçi vadeleri, sabit gider kapsamı");
  });
  it("handles negative cash even when no payments exist", () => {
    const rows = buildDecisionBrief({ ...base, available: "-20", outgoing: "0", expense: "0", reserve: null });
    expect(rows[0].detail).toContain("20,00 TL");
  });
  it("keeps incomplete data alongside a known gap, not an exact cash need", () => {
    const rows = buildDecisionBrief({ ...base, available: "50", expense: null, reserve: null, payablesIncomplete: true });
    expect(rows.map(row => row.id)).toEqual(["brief:liquidity-gap", "brief:missing-data"]);
    expect(rows[0].detail).toContain("tam ihtiyaç değildir");
  });
  it("rejects nonfinite or invalid values without fabricating a gap", () => {
    expect(buildDecisionBrief({ ...base, available: "NaN", outgoing: "-10", reserve: "Infinity" }).map(row => row.id)).toEqual(["brief:missing-data"]);
  });
  it("preserves a hidden till discrepancy, hides ordinary dismissed tasks", () => {
    const rows = buildDecisionBrief({ ...base, rules: [risk("cash:count-difference", 3), risk("stock:threshold", 2)] });
    expect(rows.map(row => row.id)).toEqual(["cash:count-difference", "brief:payment-plan"]);
  });
  it("does not recommend a blocked or invalid purchasing plan", () => {
    const rows = buildDecisionBrief({ ...base, purchase: { count: 2, net: "500", guardRequired: true, blocked: true, invalid: false } });
    expect(rows.map(row => row.id)).toEqual(["brief:purchase-blocked", "brief:payment-plan"]);
  });
  it("does not call unguarded purchasing affordable", () => {
    const rows = buildDecisionBrief({ ...base, purchase: { count: 2, net: "500", guardRequired: false, blocked: false, invalid: false } });
    expect(rows.find(row => row.id === "brief:purchase-plan")?.detail).toContain("ödeme gücü doğrulanmadı");
  });
  it("incorporates a verified early-stock scan without overriding live critical signals", () => {
    const rows = buildDecisionBrief({ ...base, expense: null, rules: [risk("stock:empty", 4)],
      proactive: { count: 2, checked: 5, evaluated: 8, leadDays: 7 } });
    expect(rows.slice(0, 3).map(row => row.id)).toEqual(["stock:empty", "brief:proactive-stock", "brief:missing-data"]);
    expect(rows[1].detail).toContain("sipariş onayı değildir");
  });
  it("has no fabricated risk with complete zero obligations", () => {
    expect(buildDecisionBrief({ ...base, outgoing: "0", expense: "0", reserve: "0" })).toEqual([]);
  });
});
