import { describe, expect, it } from "vitest";
import { assistantPeriod, parseQuestion, resolveAssistantQuestion } from "../../src/lib/smart-assistant/conversation";
import { estimateDemand, stockedDays } from "../../src/lib/smart-assistant/demand";
import Decimal from "decimal.js";
import { cashAllowance, choosePurchaseOptions, readMoney } from "../../src/lib/smart-assistant/decision";
import { readDraftPreview } from "../../src/lib/smart-assistant/draft-preview";

it("keeps every alternative inside independent net and gross ceilings", () => {
  const rows = [
    { id: "expensive", net: "9", gross: "11", critical: true, priority: 8 },
    { id: "fits", net: "7", gross: "9", critical: true, priority: 7 },
    { id: "unknown-tax", net: "1", gross: null, critical: true, priority: 6 },
  ];
  const allowance = cashAllowance("18", new Decimal(5), new Decimal(3));
  expect(allowance?.toString()).toBe("10");
  expect(choosePurchaseOptions(rows, new Decimal(10), allowance).map(row => row.ids)).toEqual([["fits"], ["fits"], ["fits"]]);
  expect(choosePurchaseOptions(rows, new Decimal(0), allowance).every(row => row.ids.length === 0)).toBe(true);
  expect(cashAllowance(null, new Decimal(0), new Decimal(0))).toBeNull();
  expect(readMoney("-1")).toBeNull();
  expect(readMoney("2,01")?.toString()).toBe("2.01");
});

it("rejects duplicated, oversized and zero-quantity draft inputs", () => {
  const row = { productId: "product-1", quantity: "1.25" };
  expect(readDraftPreview(JSON.stringify([row]))).toEqual([row]);
  expect(readDraftPreview(JSON.stringify([row, row]))).toEqual([]);
  expect(readDraftPreview(JSON.stringify([{ ...row, quantity: "0" }]))).toEqual([]);
  expect(readDraftPreview(JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ ...row, productId: "p" + i }))))).toEqual([]);
});

it("keeps only bounded purchase filters in follow-ups", () => {
  const context = { intent: "purchase", budget: "5000", count: 8 };
  expect(resolveAssistantQuestion("Peki 10.000 TL olursa?", context)).toMatchObject({ budget: "10000", count: 8 });
  expect(resolveAssistantQuestion("Bunlardan en acil 5 tanesi hangisi?", context)).toMatchObject({ budget: "5000", count: 5 });
  expect(resolveAssistantQuestion("Tedarikçilere göre ayır", context)).toMatchObject({ group: true });
  expect(resolveAssistantQuestion("Bütçemiz 5 bin lira", context)).toMatchObject({ budget: "5000" });
  expect(resolveAssistantQuestion("Tüm miktarları yüzde 20 artır", context)).toMatchObject({ adjustment: 20 });
  expect(resolveAssistantQuestion("Taslağı hazırla", { ...context, adjustment: 20 })).toMatchObject({ draft: true, adjustment: 20 });
  expect(resolveAssistantQuestion("Peki 10.000 TL olursa?", { ...context, count: 900 })).toBeNull();
  expect(resolveAssistantQuestion("Tedarikçilere göre ayır", undefined)).toBeNull();
  expect(resolveAssistantQuestion("Peki dün?", { intent: "expense" })).toEqual({ intent: "expense", period: "yesterday" });
  expect(parseQuestion("2026-02-29 ile 2026-03-02 arası cirom")).toBeNull();
  const parsed = parseQuestion("2026-02-01 ile 2026-02-02 arası cirom");
  expect(parsed).toEqual({ intent: "sales", period: "2026-02-01..2026-02-02" });
  expect(parseQuestion("10 bin TL bütçeyle hangi ürünleri almalıyım?")).toEqual({ intent: "purchase", budget: "10000" });
});

it("excludes stockout days and refuses an inconsistent movement chain", () => {
  const day = 86_400_000;
  const move = { at: 1, before: "2", after: "0", delta: "-2" };
  expect(stockedDays(0, day * 2, "2", [
    move, { at: 2, before: "0", after: "2", delta: "2" },
  ])).toEqual(new Set([day]));
  expect(stockedDays(0, day, "5", [move])).toBeNull();
  expect(estimateDemand(Array<string>(20).fill("2"), true)).toBeNull();
  expect(estimateDemand(Array<string>(21).fill("2"), true)?.horizons).toEqual([
    { days: 7, expected: "14", low: "14", high: "14" },
    { days: 14, expected: "28", low: "28", high: "28" },
    { days: 30, expected: "60", low: "60", high: "60" },
  ]);
});
import { forecastDailyFlow, forecastFlowHorizon } from "../../src/lib/smart-assistant/forecast";
import { detectExpenseIncrease } from "../../src/lib/smart-assistant/anomalies";
import { assistantHealth } from "../../src/lib/smart-assistant/health";
import { basketAssociations } from "../../src/lib/smart-assistant/associations";
import { simulateMargin } from "../../src/lib/smart-assistant/scenario";

it("calculates price and cost changes separately at fixed volume", () => {
  const result = simulateMargin("100", "20", "5", "10");
  expect(result?.revenue.toString()).toBe("105");
  expect(result?.profit.toString()).toBe("17");
  expect(result?.change.toString()).toBe("-3");
  expect(simulateMargin("100", "20", "-100", "0")?.margin).toBeNull();
  expect(simulateMargin("100", "20", "-101", "0")).toBeNull();
});

it("reports health coverage and leaves missing data unscored", () => {
  const input = { activeProducts: 10, criticalProducts: 2, netSales: "100", grossProfit: "10", cash: null, debtors: 0, exceededCredit: 0 };
  expect(assistantHealth(input)).toMatchObject({ overall: 65, coverage: 2 });
  expect(assistantHealth({ ...input, grossProfit: null })).toMatchObject({ overall: null, coverage: 1 });
});

it("deduplicates items per basket, requires enough records and reports directional associations", () => {
  const baskets = [...Array.from({ length: 5 }, () => ["a", "a", "b"]), ...Array.from({ length: 25 }, () => ["c"])];
  expect(basketAssociations(baskets.slice(0, 29))).toEqual([]);
  expect(basketAssociations(baskets)).toEqual([
    { left: "a", right: "b", count: 5, support: 5 / 30, confidence: 1, reverseConfidence: 1, lift: 6 },
  ]);
});

describe("Akıllı Asistan tarihleri ve soru yönlendirmesi", () => {
  const now = new Date("2026-12-20T22:30:00Z");

  it("uses Istanbul midnight and does not include today's partial data in rolling periods", () => {
    expect(assistantPeriod("today", now).from.toISOString()).toBe("2026-12-20T21:00:00.000Z");
    const week = assistantPeriod("7", now);
    expect(week.from.toISOString()).toBe("2026-12-13T21:00:00.000Z");
    expect(week.to.toISOString()).toBe("2026-12-20T21:00:00.000Z");
    expect(assistantPeriod("week", now).from).toEqual(assistantPeriod("today", now).from);
  });

  it("routes Turkish questions without confusing revenue, profit or out-of-scope requests", () => {
    expect(parseQuestion("BUGÜNKÜ CİROM ne kadar?")).toEqual({ intent: "sales", period: "today" });
    expect(parseQuestion("Bu ay brut karim ne kadar?")).toEqual({ intent: "profit", period: "month" });
    expect(parseQuestion("Bu hafta ne kadar gider yaptım?")).toEqual({ intent: "expense", period: "week" });
    expect(parseQuestion("Hangi ürünlerin stoğu bitiyor?")).toMatchObject({ intent: "stock" });
    expect(parseQuestion("Bugünkü kart cirom?")).toBeNull();
    expect(parseQuestion("Geçen aya göre ciro?")).toBeNull();
    expect(parseQuestion("Bu ay net kârım ne kadar?")).toBeNull();
    expect(parseQuestion("Bu ay en çok kâr ettiğim 10 ürün hangisi?")).toEqual({ intent: "profit-ranking", period: "month", count: 10 });
    expect(parseQuestion("20.000 TL bütçeyle hangi ürünleri almalıyım?")).toEqual({ intent: "purchase", budget: "20000" });
    expect(parseQuestion("120,50 TL bütçeyle hangi ürünleri almalıyım?")).toEqual({ intent: "purchase", budget: "120.50" });
    expect(parseQuestion("-200 TL bütçeyle hangi ürünleri almalıyım?")).toBeNull();
    expect(parseQuestion("a".repeat(241))).toBeNull();
  });
});

describe("Nakit hareketi tahmini", () => {
  it("chooses the weekday model when the held-out week repeats the pattern", () => {
    const week = ["-10.50", "1.25", "2.50", "3.00", "4.00", "5.00", "6.00"];
    expect(forecastDailyFlow([...week, ...week, ...week])).toMatchObject({
      method: "previous-weekday", value: "-10.50", low: "-10.50", high: "-10.50", error: "0.00",
    });
  });

  it("does not forecast a short history or a run of empty days", () => {
    expect(forecastDailyFlow(Array<string>(20).fill("1"))).toBeNull();
    expect(forecastDailyFlow(Array<string>(30).fill("0"))).toBeNull();
  });

  it("uses separate complete validation periods for a multi-day cash estimate", () => {
    expect(forecastFlowHorizon(Array<string>(80).fill("2"), 30)).toBeNull();
    expect(forecastFlowHorizon(Array<string>(81).fill("2"), 30)).toMatchObject({ value: "60.00", low: "60.00", high: "60.00" });
  });
});

it("detects an elevated expense only with a non-degenerate historical baseline", () => {
  const baseline = Array.from({ length: 14 }, (_, index) => String(10 + index % 4));
  expect(detectExpenseIncrease(baseline, "80")?.days).toBe(14);
  expect(detectExpenseIncrease(baseline, "12")).toBeNull();
  expect(detectExpenseIncrease(Array<string>(14).fill("10"), "80")).toBeNull();
});
