import { describe, expect, it } from "vitest";
import {
  istanbulDateKey,
  istanbulDayBounds,
  istanbulDayStart,
  istanbulTodayStart,
  istanbulWeekdayIndex,
  addCalendarDays,
  parseCalendarDay,
} from "../../src/lib/smart-assistant/time";
import { assistantPeriod } from "../../src/lib/smart-assistant/conversation";

describe("Istanbul business calendar", () => {
  it("keeps the previous day before local midnight", () => {
    expect(istanbulDateKey(new Date("2026-12-25T20:59:59Z"))).toBe("2026-12-25");
  });

  it("changes the day at local midnight", () => {
    expect(istanbulDateKey(new Date("2026-12-25T21:00:00Z"))).toBe("2026-12-26");
  });

  it("returns the correct UTC instant for midnight", () => {
    expect(istanbulDayStart("2026-12-26").toISOString()).toBe("2026-12-25T21:00:00.000Z");
  });

  it("uses Istanbul's historical offset rather than a fixed three hours", () => {
    const bounds = istanbulDayBounds("2015-01-15");
    expect(bounds.from.toISOString()).toBe("2015-01-14T22:00:00.000Z");
    expect(bounds.to.toISOString()).toBe("2015-01-15T22:00:00.000Z");
  });

  it("finds the start of the current Istanbul day", () => {
    expect(istanbulTodayStart(new Date("2026-12-26T14:00:00Z")))
      .toEqual(istanbulDayStart("2026-12-26"));
  });

  it("crosses year boundaries", () => {
    expect(addCalendarDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addCalendarDays("2027-01-01", -1)).toBe("2026-12-31");
  });

  it("handles leap years", () => {
    expect(addCalendarDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addCalendarDays("2028-02-29", 1)).toBe("2028-03-01");
  });

  it("rejects invalid calendar dates", () => {
    expect(parseCalendarDay("2026-02-29")).toBeNull();
    expect(parseCalendarDay("2026-13-01")).toBeNull();
    expect(parseCalendarDay("2026-1-01")).toBeNull();
  });

  it("rejects invalid calendar offsets", () => {
    expect(() => addCalendarDays("2026-12-25", 0.5)).toThrow();
    expect(() => addCalendarDays("2026-12-25", Infinity)).toThrow();
  });

  it("uses Monday as weekday zero", () => {
    expect(istanbulWeekdayIndex("2026-12-21")).toBe(0);
    expect(istanbulWeekdayIndex("2026-12-27")).toBe(6);
  });

  it("starts the week on local Monday", () => {
    const now = new Date("2026-12-23T12:00:00Z");
    expect(assistantPeriod("week", now).from)
      .toEqual(istanbulDayStart("2026-12-21"));
  });

  it("keeps the previous week half-open", () => {
    const range = assistantPeriod("previous-week", new Date("2026-12-23T12:00:00Z"));
    expect(range.from).toEqual(istanbulDayStart("2026-12-14"));
    expect(range.to).toEqual(istanbulDayStart("2026-12-21"));
  });

  it("excludes today's partial data from rolling periods", () => {
    const range = assistantPeriod("30", new Date("2027-01-01T12:00:00Z"));
    expect(range.from).toEqual(istanbulDayStart("2026-12-02"));
    expect(range.to).toEqual(istanbulDayStart("2027-01-01"));
  });
});
