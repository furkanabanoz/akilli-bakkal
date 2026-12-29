export const SAAS_MODULES = [
  "POS", "INVENTORY", "CUSTOMERS", "SUPPLIERS", "CASH", "ACCOUNTING", "REPORTS", "SMART_ASSISTANT",
] as const;
export type SaasModule = typeof SAAS_MODULES[number];
export type Entitlements = { maxUsers: number | null; maxProducts: number | null; modules: SaasModule[] };
export type BillingInterval = "MONTH" | "YEAR";

const MAX_MINOR_AMOUNT = 2_147_483_647;
const MODULE_SET = new Set<string>(SAAS_MODULES);

export class BillingError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "BillingError";
  }
}

export function boundedInteger(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new BillingError("INVALID_INPUT", `${label} ${min}–${max} aralığında tam sayı olmalıdır.`);
  }
  return value;
}

export function parseEntitlements(value: unknown): Entitlements {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new BillingError("INVALID_ENTITLEMENTS", "Paket hakları geçersiz.");
  }
  const item = value as Record<string, unknown>;
  if (Object.keys(item).sort().join(",") !== "maxProducts,maxUsers,modules") {
    throw new BillingError("INVALID_ENTITLEMENTS", "Paket haklarında yalnızca kullanıcı sınırı, ürün sınırı ve modüller bulunabilir.");
  }
  const limit = (raw: unknown, label: string, max: number) => raw === null ? null : boundedInteger(raw, 1, max, label);
  const modules = Array.isArray(item.modules) ? Array.from(item.modules) : [];
  if (!modules.length || modules.length > SAAS_MODULES.length || modules.some((module) => typeof module !== "string" || !MODULE_SET.has(module)) || new Set(modules).size !== modules.length) {
    throw new BillingError("INVALID_ENTITLEMENTS", "En az bir geçerli ve benzersiz modül seçin.");
  }
  if (modules.includes("POS") && (!modules.includes("INVENTORY") || !modules.includes("CASH"))) {
    throw new BillingError("INVALID_ENTITLEMENTS", "POS için stok ve kasa modülleri de seçilmelidir.");
  }
  return {
    maxUsers: limit(item.maxUsers, "Kullanıcı sınırı", 100_000),
    maxProducts: limit(item.maxProducts, "Ürün sınırı", 1_000_000),
    modules: SAAS_MODULES.filter((module) => modules.includes(module)),
  };
}

export function parseMinorAmount(value: unknown, allowZero = false): number {
  return boundedInteger(value, allowZero ? 0 : 1, MAX_MINOR_AMOUNT, "Kuruş tutarı");
}

export function parseInterval(value: unknown): BillingInterval {
  if (value !== "MONTH" && value !== "YEAR") throw new BillingError("INVALID_INPUT", "Geçersiz abonelik dönemi.");
  return value;
}

export function normalizedText(value: unknown, min: number, max: number, label: string): string {
  if (typeof value !== "string" || value.length > max * 4) throw new BillingError("INVALID_INPUT", `${label} geçersiz.`);
  const text = value.normalize("NFKC").trim();
  if (text.length < min || text.length > max || /[\p{Cc}\p{Cf}]/u.test(text)) throw new BillingError("INVALID_INPUT", `${label} ${min}–${max} karakter olmalıdır.`);
  return text;
}

export function normalizePlanCode(value: unknown): string {
  const code = normalizedText(value, 2, 40, "Paket kodu").toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{1,39}$/.test(code)) throw new BillingError("INVALID_INPUT", "Paket kodu Latin harf, rakam ve tire içermelidir.");
  return code;
}

export function normalizeBankReference(account: unknown, reference: unknown): string {
  const ns = normalizedText(account, 2, 40, "Banka hesabı etiketi");
  const ref = normalizedText(reference, 1, 120, "Banka işlem referansı");
  // Delimiters cannot appear in either component, so different pairs cannot collide.
  const pattern = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
  if (!pattern.test(ns) || !pattern.test(ref)) throw new BillingError("INVALID_INPUT", "Banka etiketi ve referansı boşluk içermeyen Latin harf, rakam veya ./_- karakterlerinden oluşmalıdır.");
  return `${ns.toUpperCase()}:${ref.toUpperCase()}`;
}

export function validDate(value: unknown, label: string): Date {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new BillingError("INVALID_INPUT", `${label} geçersiz.`);
  }
  return new Date(value.getTime());
}

export function plusUtcDays(value: Date, days: number): Date {
  const next = new Date(validDate(value, "Tarih"));
  next.setUTCDate(next.getUTCDate() + boundedInteger(days, 0, 365, "Gün sayısı"));
  return validDate(next, "Hesaplanan tarih");
}

/** Calendar billing, not fixed 30/365-day approximations. Clamp at short month ends. */
export function billingPeriodEnd(value: Date, interval: BillingInterval): Date {
  const next = validDate(value, "Dönem başlangıcı");
  const day = next.getUTCDate();
  const months = parseInterval(interval) === "MONTH" ? 1 : 12;
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months + 1, 0);
  const maxDay = next.getUTCDate();
  next.setUTCDate(Math.min(day, maxDay));
  return validDate(next, "Dönem sonu");
}
