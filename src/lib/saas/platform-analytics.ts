import "server-only";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";

export const onboardingFilters = ["all", "owner", "catalog", "sale", "device"] as const;
export type OnboardingFilter = typeof onboardingFilters[number];
export const onboardingLabels: Record<OnboardingFilter, string> = {
  all: "Tüm eksikler", owner: "Aktif doğrulanmış işletme sahibi yok", catalog: "Ürün yok",
  sale: "İlk satış yok", device: "Eşleşmiş POS cihazı yok",
};
export function onboardingWhere(filter: OnboardingFilter): Prisma.StoreWhereInput {
  const conditions = {
    owner: { users: { none: { role: "OWNER", active: true, emailVerified: true } } },
    catalog: { products: { none: {} } },
    sale: { sales: { none: { status: { not: "VOIDED" } } } },
    device: { posDevices: { none: { enrolledAt: { not: null }, revokedAt: null } } },
  } satisfies Record<string, Prisma.StoreWhereInput>;
  return filter === "all" ? { OR: Object.values(conditions) } : conditions[filter];
}

export async function platformAnalytics(now: Date, days: 7 | 30 | 90, filter: OnboardingFilter, page: number) {
  const since = new Date(now.getTime() - days * 86400000);
  const recentSale = { createdAt: { gte: since, lte: now }, status: { not: "VOIDED" as const } };
  const filterWhere = onboardingWhere(filter);
  const [total, newStores, activeStores, activated, owners, catalog, sale, device, groups, payments, prices, queueCount, queue, trend] = await prisma.$transaction([
    prisma.store.count(),
    prisma.store.count({ where: { createdAt: { gte: since, lte: now } } }),
    prisma.store.count({ where: { sales: { some: recentSale } } }),
    prisma.store.count({ where: { sales: { some: { status: { not: "VOIDED" } } }, users: { some: { role: "OWNER", active: true, emailVerified: true } }, products: { some: {} } } }),
    prisma.store.count({ where: onboardingWhere("owner") }),
    prisma.store.count({ where: onboardingWhere("catalog") }),
    prisma.store.count({ where: onboardingWhere("sale") }),
    prisma.store.count({ where: onboardingWhere("device") }),
    prisma.$queryRaw<{state: string; count: number}[]>`SELECT state::text AS state,count(*)::int AS count FROM "SaasSubscription" GROUP BY state ORDER BY state`,
    prisma.saasPayment.aggregate({ where: { currency: "TRY", receivedAt: { gte: since, lte: now }, reversal: null }, _sum: { amountMinor: true }, _count: { _all: true } }),
    prisma.$queryRaw<{monthlyMinor: string}[]>`SELECT COALESCE(SUM(CASE WHEN p.interval='YEAR' THEN p."amountMinor"::numeric/12 ELSE p."amountMinor"::numeric END),0)::text AS "monthlyMinor" FROM "SaasSubscription" s JOIN "SaasPlanPrice" p ON p.id=s."priceId" WHERE s.state='ACTIVE' AND s."accessUntil" > ${now} AND p.currency='TRY'`,
    prisma.store.count({ where: filterWhere }),
    prisma.store.findMany({ where: filterWhere, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page-1)*25, take: 25, select: { id: true, name: true, createdAt: true, _count: { select: { users: { where: { role: "OWNER", active: true, emailVerified: true } }, products: true, sales: { where: { status: { not: "VOIDED" } } }, posDevices: { where: { enrolledAt: { not: null }, revokedAt: null } } } } } }),
    prisma.$queryRaw<{day: string; stores: number}[]>`SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul','YYYY-MM-DD') AS day, count(*)::int AS stores FROM "Store" WHERE "createdAt" >= ${since} AND "createdAt" <= ${now} GROUP BY 1 ORDER BY 1`,
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  return { total, newStores, activeStores, activated, owners, catalog, sale, device, groups, payments, monthlyMinor: prices[0]?.monthlyMinor ?? "0", queueCount, queue, trend };
}
