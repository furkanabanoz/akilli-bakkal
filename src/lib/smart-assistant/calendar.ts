import "server-only";

import { businessDay } from "@/lib/customer-credit";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";
import { istanbulDateKey } from "./time";
import { recommendationTitle } from "./recommendation-history";

export async function getOperatingCalendar(storeId: string, userId: string, window: "today" | "tomorrow" | "7" | "30", now: Date,
  payables: readonly { supplierId: string; name: string; consistent: boolean; schedule: readonly { date: string; amount: string }[] }[] = []) {
  const day = 86_400_000;
  const offset = window === "tomorrow" ? day : 0;
  const length = window === "7" ? 7 : window === "30" ? 30 : 1;
  const dateStart = +businessDay(now) + offset;
  const instantStart = +assistantPeriod("today", now).from + offset;
  const bounds = (start: number) => ({ gte: new Date(start), lt: new Date(start + length * day) });
  const limit = 12;
  const [orders, campaigns, reminders] = await prisma.$transaction([
    prisma.procurementOrder.findMany({
      where: { storeId, status: { in: ["APPROVED", "PARTIAL"] }, expectedAt: bounds(dateStart), supplier: { storeId } },
      orderBy: [{ expectedAt: "asc" }, { id: "asc" }], take: limit + 1,
      select: { id: true, reference: true, expectedAt: true, supplier: { select: { name: true } } },
    }),
    prisma.campaign.findMany({
      where: { storeId, active: true, startsAt: bounds(instantStart) },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }], take: limit + 1,
      select: { id: true, name: true, startsAt: true },
    }),
    prisma.smartRecommendationState.findMany({
      where: { storeId, userId, status: "SNOOZED", expiresAt: { ...bounds(instantStart), gte: new Date(Math.max(+now, instantStart)) } },
      orderBy: [{ expiresAt: "asc" }, { fingerprint: "asc" }], take: limit + 1,
      select: { fingerprint: true, expiresAt: true },
    }),
  ], { isolationLevel: "RepeatableRead" });

  const startLabel = new Date(dateStart).toISOString().slice(0, 10);
  const endLabel = new Date(dateStart + length * day).toISOString().slice(0, 10);
  const datedBills = payables.filter(account => account.consistent).flatMap(account => account.schedule
    .filter(row => row.date >= startLabel && row.date < endLabel)
    .map(row => ({ key: `${account.supplierId}:${row.date}`, date: row.date, category: "Belgeli tedarikçi ödemesi",
      title: `${account.name} · ${row.amount.replace(".", ",")} TL`, href: `/suppliers/${encodeURIComponent(account.supplierId)}` })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  const items = [
    ...datedBills.slice(0, limit),
    ...orders.slice(0, limit).flatMap(order => order.expectedAt ? [{
      key: order.id, date: order.expectedAt.toISOString().slice(0, 10), category: "Beklenen teslim",
      title: `${order.supplier.name} · ${order.reference}`, href: "/purchases/orders",
    }] : []),
    ...campaigns.slice(0, limit).map(campaign => ({
      key: campaign.id, date: istanbulDateKey(campaign.startsAt), category: "Planlı kampanya başlangıcı", title: campaign.name, href: "/products/campaigns",
    })),
    ...reminders.slice(0, limit).flatMap(item => item.expiresAt ? [{
      key: item.fingerprint, date: istanbulDateKey(item.expiresAt), category: "Erteleme süresi sonu",
      title: recommendationTitle(item.fingerprint), href: "#recommendations",
    }] : []),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  return { items, truncated: [orders, campaigns, reminders, datedBills].some(rows => rows.length > limit) };
}
