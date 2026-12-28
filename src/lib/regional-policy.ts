/**
 * Display policy only. This module does not authorize fiscal transactions
 * in another jurisdiction or change historical accounting records.
 */
export const regionalPolicies = {
  TR: { country: "TR", locale: "tr-TR", currency: "TRY", timeZone: "Europe/Istanbul", fiscalSupport: "existing" },
  IE: { country: "IE", locale: "en-IE", currency: "EUR", timeZone: "Europe/Dublin", fiscalSupport: "unverified" },
} as const;

export type RegionCode = keyof typeof regionalPolicies;
export type RegionalPolicy = (typeof regionalPolicies)[RegionCode];

export function regionalPolicy(country: string = "TR"): RegionalPolicy {
  if (country !== "TR" && country !== "IE") throw new Error("UNSUPPORTED_REGION");
  return regionalPolicies[country];
}

export function requireSupportedFiscalRegion(country: string): RegionalPolicy {
  const policy = regionalPolicy(country);
  if (policy.fiscalSupport !== "existing") throw new Error("FISCAL_REGION_NOT_ENABLED");
  return policy;
}

export function formatRegionalMoney(amount: number, country: RegionCode = "TR") {
  if (!Number.isFinite(amount)) throw new Error("INVALID_DISPLAY_AMOUNT");
  const policy = regionalPolicy(country);
  return new Intl.NumberFormat(policy.locale, { style: "currency", currency: policy.currency }).format(amount);
}

export function regionalBusinessDate(date: Date, country: RegionCode = "TR") {
  const policy = regionalPolicy(country);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: policy.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
