/** Display only known, validated billing metadata. Never expose raw entitlement JSON. */
const moduleLabels = {
  POS: "Satış noktası",
  INVENTORY: "Ürün ve stok yönetimi",
  CUSTOMERS: "Müşteri hesapları",
  SUPPLIERS: "Tedarikçi yönetimi",
  CASH: "Kasa ve giderler",
  ACCOUNTING: "Muhasebe",
  REPORTS: "Raporlar",
  SMART_ASSISTANT: "Akıllı Asistan",
} as const;

type ModuleKey = keyof typeof moduleLabels;

function formatLimit(value: unknown): string | null {
  if (value === null) return "Sınırsız";
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) return null;
  return value.toLocaleString("tr-TR");
}

export function entitlementPresentation(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { users: null, products: null, modules: [] as string[] };
  }
  const data = value as Record<string, unknown>;
  const modules = Array.isArray(data.modules)
    ? [...new Set(data.modules.filter((key): key is ModuleKey =>
      typeof key === "string" && Object.hasOwn(moduleLabels, key)))].map(key => moduleLabels[key])
    : [];
  return { users: formatLimit(data.maxUsers), products: formatLimit(data.maxProducts), modules };
}

export function formatSaasMoney(amountMinor: number): string {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) return "Tutara ulaşılamıyor";
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(amountMinor / 100);
}

export function formatSaasDate(value: Date | null): string {
  if (!value || !Number.isFinite(value.getTime())) return "—";
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul",
  }).format(value);
}

export function billingIntervalLabel(interval: "MONTH" | "YEAR") {
  return interval === "MONTH" ? "Aylık" : "Yıllık";
}

export function subscriptionStateLabel(state: "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED" | "SUSPENDED") {
  switch (state) {
    case "TRIAL": return "Deneme";
    case "ACTIVE": return "Aktif";
    case "PAST_DUE": return "Ödeme süresi geçmiş";
    case "CANCELED": return "Yenileme iptal edilmiş";
    case "SUSPENDED": return "Askıya alınmış";
  }
}

export function billingHistoryPage(input: string | string[] | undefined): number {
  if (typeof input !== "string" || !/^\d{1,5}$/.test(input)) return 1;
  const page = Number(input);
  return page >= 1 && page <= 10_000 ? page : 1;
}

/** Only explicit operator configuration can expose payment instructions. */
export function supportEmail(value: string | undefined): string | null {
  const address = value?.trim();
  if (!address || address.length > 254 || !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(address)) return null;
  return address;
}

export function supportHref(email: string | null, subject: string) {
  if (!email || supportEmail(email) !== email) return null;
  return `mailto:${encodeURIComponent(email).replace("%40", "@")}?subject=${encodeURIComponent(subject)}`;
}

export function turkishIban(value: string | undefined): string | null {
  const normalized = value?.replace(/\s/g, "").toUpperCase() ?? "";
  if (!/^TR\d{24}$/.test(normalized)) return null;
  const rearranged = normalized.slice(4) + "2927" + normalized.slice(2, 4); // T=29, R=27
  let remainder = 0;
  for (const digit of rearranged) remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder === 1 ? normalized : null;
}

export function bankTransferConfig(iban: string | undefined, beneficiary: string | undefined) {
  const verifiedIban = turkishIban(iban);
  const verifiedBeneficiary = beneficiary?.trim();
  if (!verifiedIban || !verifiedBeneficiary || verifiedBeneficiary.length > 120 || /[\p{Cc}\p{Cf}]/u.test(verifiedBeneficiary)) return null;
  return { iban: verifiedIban.replace(/(.{4})(?=.)/g, "$1 "), beneficiary: verifiedBeneficiary };
}
