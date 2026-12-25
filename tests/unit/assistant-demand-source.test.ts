import { describe, expect, it } from "vitest";
import { selectDemandSource } from "@/lib/smart-assistant/demand-source";

const base = {
  forecastDaily: "3.125",
  recordedDaily: "2",
  historyDays: 90,
  coveredDays: 60,
  integrity: "VERIFIED" as const,
};

describe("Shared assistant demand source", () => {
  it("prioritizes verified demand forecasts", () => {
    expect(selectDemandSource(base)).toEqual({
      daily: "3.125",
      source: "STOCK_ADJUSTED",
      confidence: "MODEL_BASED",
    });
  });

  it("labels recorded sales as low confidence", () => {
    expect(selectDemandSource({
      ...base,
      forecastDaily: null,
      integrity: "INSUFFICIENT",
      coveredDays: 10,
    })).toEqual({
      daily: "2",
      source: "RECORDED_SALES",
      confidence: "LOW",
    });
  });

  it("blocks fallback when integrity is invalid", () => {
    expect(selectDemandSource({
      ...base,
      forecastDaily: null,
      integrity: "INVALID",
    }).daily).toBeNull();
  });

  it("rejects forecasts with invalid integrity", () => {
    expect(selectDemandSource({
      ...base, integrity: "INVALID",
    }).daily).toBeNull();
  });

  it("requires verified forecast integrity", () => {
    expect(selectDemandSource({
      ...base, integrity: "INSUFFICIENT",
    }).daily).toBeNull();
  });

  it("requires at least 21 stocked days", () => {
    expect(selectDemandSource({
      ...base, coveredDays: 20,
    }).daily).toBeNull();
  });

  it("accepts exactly 21 stocked days", () => {
    expect(selectDemandSource({
      ...base, coveredDays: 21,
    }).daily).toBe("3.125");
  });

  it("requires 30 days for recorded sales fallback", () => {
    expect(selectDemandSource({
      ...base,
      forecastDaily: null,
      integrity: "INSUFFICIENT",
      historyDays: 29,
    }).daily).toBeNull();
  });

  it("accepts exactly 30 days for fallback", () => {
    expect(selectDemandSource({
      ...base,
      forecastDaily: null,
      integrity: "INSUFFICIENT",
      historyDays: 30,
    }).daily).toBe("2");
  });

  it("does not invent demand for an absent forecast", () => {
    expect(selectDemandSource({
      ...base, forecastDaily: null,
    }).daily).toBeNull();
  });

  it("preserves zero instead of treating it as missing", () => {
    expect(selectDemandSource({
      ...base, forecastDaily: "0",
    }).daily).toBe("0");
  });

  it.each(["-1", "NaN", "Infinity", "invalid", "100000000"])(
    "rejects invalid forecast %s", forecastDaily => {
      expect(selectDemandSource({
        ...base, forecastDaily,
      }).daily).toBeNull();
    },
  );

  it.each(["-1", "NaN", "Infinity", "invalid", "100000000"])(
    "rejects invalid recorded demand %s", recordedDaily => {
      expect(selectDemandSource({
        ...base,
        forecastDaily: null,
        recordedDaily,
        integrity: "INSUFFICIENT",
      }).daily).toBeNull();
    },
  );

  it.each([-1, 91, 1.5, NaN, Infinity])(
    "rejects invalid coverage %s", coveredDays => {
      expect(selectDemandSource({
        ...base, coveredDays,
      }).daily).toBeNull();
    },
  );

  it.each([-1, 1.5, NaN, Infinity])(
    "rejects invalid history %s", historyDays => {
      expect(selectDemandSource({
        ...base, historyDays,
      }).daily).toBeNull();
    },
  );
});
