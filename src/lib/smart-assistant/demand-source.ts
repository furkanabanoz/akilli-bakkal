import Decimal from "decimal.js";

type DemandInput = {
  forecastDaily: string | null;
  forecastQuality: "HIGH" | "MEDIUM" | "LOW" | null;
  recordedDaily: string | null;
  historyDays: number;
  coveredDays: number;
  integrity: "VERIFIED" | "INSUFFICIENT" | "INVALID";
};

function validDaily(raw: string | null) {
  if (raw === null) return null;
  try {
    const value = new Decimal(raw);
    return value.isFinite() && value.gte(0) && value.lt("100000000")
      ? value.toString() : null;
  } catch {
    return null;
  }
}

export function selectDemandSource(input: DemandInput) {
  const unavailable = {
    daily: null,
    source: "UNAVAILABLE" as const,
    confidence: "NONE" as const,
  };

  if (
    input.integrity === "INVALID" ||
    !Number.isSafeInteger(input.historyDays) ||
    input.historyDays < 0 ||
    !Number.isInteger(input.coveredDays) ||
    input.coveredDays < 0 ||
    input.coveredDays > 90
  ) return unavailable;

  if (input.forecastDaily !== null) {
    const forecast = validDaily(input.forecastDaily);
    if (
      forecast === null ||
      input.integrity !== "VERIFIED" ||
      (input.forecastQuality !== "HIGH" && input.forecastQuality !== "MEDIUM") ||
      input.coveredDays < (input.forecastQuality === "HIGH" ? 56 : 35)
    ) return unavailable;

    return {
      daily: forecast,
      source: "STOCK_ADJUSTED" as const,
      confidence: "MODEL_BASED" as const,
    };
  }

  if (input.integrity !== "INSUFFICIENT") return unavailable;

  const recorded = validDaily(input.recordedDaily);
  if (recorded !== null && input.historyDays >= 30) {
    return {
      daily: recorded,
      source: "RECORDED_SALES" as const,
      confidence: "LOW" as const,
    };
  }

  return unavailable;
}
