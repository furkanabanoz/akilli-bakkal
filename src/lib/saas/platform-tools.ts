import type { Prisma } from "@/generated/prisma/client";

export const STORE_FILTERS = ["all", "unenrolled", "trial", "active", "due", "suspended", "legacy"] as const;
export type StoreFilter = typeof STORE_FILTERS[number];
export const STORE_FILTER_LABELS: Record<StoreFilter, string> = {
  all: "Tüm işletmeler", unenrolled: "Aboneliği olmayan", trial: "Denemede", active: "Aktif abonelik",
  due: "7 gün içinde biten / geçmiş", suspended: "Askıda", legacy: "Eski işletme erişimi",
};
export function queryText(value: unknown, max = 100): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
export function queryPage(value: unknown): number {
  return typeof value === "string" && /^\d{1,5}$/.test(value) ? Math.min(1000, Math.max(1, Number(value))) : 1;
}
export function storeFilter(value: unknown): StoreFilter {
  return STORE_FILTERS.find(filter => filter === value) ?? "all";
}
export function storeWhere(query: string, filter: StoreFilter, now: Date): Prisma.StoreWhereInput {
  const conditions: Prisma.StoreWhereInput[] = [];
  if (query) conditions.push({ OR: [{ name: { contains: query, mode: "insensitive" } }, { id: query }] });
  switch (filter) {
    case "unenrolled": conditions.push({ saasSubscription: null }); break;
    case "trial": conditions.push({ saasSubscription: { is: { state: "TRIAL", accessUntil: { gt: now } } } }); break;
    case "active": conditions.push({ saasSubscription: { is: { state: "ACTIVE", accessUntil: { gt: now } } } }); break;
    case "due": conditions.push({ saasSubscription: { is: { state: { not: "SUSPENDED" }, accessUntil: { lte: new Date(now.getTime() + 7 * 86400000) } } } }); break;
    case "suspended": conditions.push({ saasSubscription: { is: { state: "SUSPENDED" } } }); break;
    case "legacy": conditions.push({ saasLegacyAccess: true, saasSubscription: null }); break;
  }
  return conditions.length ? { AND: conditions } : {};
}
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  OWNER_ASSISTED_VERIFICATION_ISSUED: "Manuel doğrulama bağlantısı oluşturuldu",
  OWNER_INVITATION_CREATED: "İşletme daveti oluşturuldu", OWNER_INVITATION_REISSUED: "Davet bağlantısı yenilendi", OWNER_INVITATION_REVOKED: "İşletme daveti iptal edildi",
  SUPPORT_REPLY: "Destek yanıtı gönderildi", SUPPORT_STATUS: "Destek durumu değiştirildi", ANNOUNCEMENT_DRAFT: "Duyuru taslağı oluşturuldu", ANNOUNCEMENT_PUBLISH: "Duyuru yayınlandı", ANNOUNCEMENT_ARCHIVE: "Duyuru arşivlendi",
  PLATFORM_SESSION_STARTED: "Yönetici girişi", PLATFORM_SESSION_ENDED: "Yönetici çıkışı",
  PLATFORM_SESSIONS_REVOKED: "Diğer oturumlar kapatıldı", PLATFORM_ADMIN_CLI_CREATE: "Yönetici oluşturuldu",
  PLATFORM_ADMIN_CLI_ROTATE: "Yönetici güvenliği yenilendi", PLATFORM_ADMIN_CLI_DISABLE: "Yönetici devre dışı bırakıldı", PLAN_CREATE: "Paket oluşturuldu",
  PLAN_PUBLICATION: "Paket yayın durumu değiştirildi", PRICE_CREATE: "Fiyat sürümü oluşturuldu",
  TRIAL_ENROLL: "Deneme aboneliği oluşturuldu", SUBSCRIPTION_STATE: "Abonelik durumu değiştirildi",
  BANK_PAYMENT: "Banka tahsilatı kaydedildi", BANK_PAYMENT_REVERSE: "Banka tahsilatı terslendi",
};
export function auditActionLabel(action: string) { return AUDIT_ACTION_LABELS[action] ?? action; }
export function formatPlatformDate(value: Date | null, withTime = false) {
  return value ? new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", ...(withTime ? { timeStyle: "short" as const } : {}), timeZone: "Europe/Istanbul" }).format(value) : "—";
}
export function quotaState(used: number, maximum: number | null) {
  if (maximum === null) return { label: "Sınırsız", percent: null, level: "normal" as const };
  const percent = Math.round(100 * used / maximum);
  return { label: `${used.toLocaleString("tr-TR")} / ${maximum.toLocaleString("tr-TR")}`, percent,
    level: used >= maximum ? "full" as const : used / maximum >= .8 ? "near" as const : "normal" as const };
}
