import { describe, expect, it } from "vitest";
import { assistantPeriod, parseQuestion } from "../../src/lib/smart-assistant/conversation";
import { forecastDailyFlow } from "../../src/lib/smart-assistant/forecast";
import { detectExpenseIncrease } from "../../src/lib/smart-assistant/anomalies";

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
});

it("detects an elevated expense only with a non-degenerate historical baseline", () => {
  const baseline = Array.from({ length: 14 }, (_, index) => String(10 + index % 4));
  expect(detectExpenseIncrease(baseline, "80")?.days).toBe(14);
  expect(detectExpenseIncrease(baseline, "12")).toBeNull();
  expect(detectExpenseIncrease(Array<string>(14).fill("10"), "80")).toBeNull();
});
