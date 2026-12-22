import { paymentMethodLabel } from "@/lib/payment-labels";
import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { monthWindow } from "@/lib/monthly-plan";

type Total = { count: number; total: Prisma.Decimal };
type Product = { id: string; name: string; category: string; total: Prisma.Decimal; profit: Prisma.Decimal | null };
const currency = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const money = (value: Prisma.Decimal) => currency.format(value.toNumber());

export default async function Insights() {
  const { storeId, role } = await requireWorkspaceRole(["OWNER","MANAGER"], "/insights");
  const now = new Date();
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(now);
  const today = new Date(day + "T00:00:00+03:00");
  const ago = (days: number) => new Date(today.getTime() - days * 86400000);
  const month = monthWindow(day.slice(0,7))!;
  const previous = monthWindow(month.previous)!;
  const period = async (start: Date, end: Date) => prisma.sale.aggregate({
    where: { storeId, status: { not: "VOIDED" }, createdAt: { gte: start, lt: end } },
    _sum: { total: true }, _count: true, _avg: { total: true },
  });
  const [week, priorWeek, currentMonth, priorMonth, hours, payments, products, missing, late, cash, debt, returns] = await Promise.all([
    period(ago(6),now), period(ago(13),ago(6)), period(month.start,now), period(previous.start,month.start),
    prisma.$queryRaw<(Total & { hour: number })[]>`
      SELECT EXTRACT(hour FROM "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Istanbul')::int AS hour,
        count(*)::int AS count, sum(total) AS total FROM "Sale"
      WHERE "storeId"=${storeId} AND "createdAt">=${month.start} AND "createdAt"<${now} AND status <> 'VOIDED'
      GROUP BY 1 ORDER BY count DESC, hour`,
    prisma.salePayment.groupBy({ by: ["method"], where: { storeId, sale: { storeId, status: { not: "VOIDED" },
      createdAt: { gte: month.start, lt: now } } }, _sum: { amount: true } }),
    prisma.$queryRaw<Product[]>`
      SELECT p.id, p.name, COALESCE(c.name,'Kategorisiz') AS category, SUM(i."lineTotal") AS total,
        CASE WHEN bool_and(i."costAmount" IS NOT NULL)
          THEN SUM(i."lineTotal"*100/(100+i."vatRate")-i."costAmount") END AS profit
      FROM "SaleItem" i JOIN "Sale" s ON s.id=i."saleId"
      JOIN "Product" p ON p.id=i."productId" AND p."storeId"=s."storeId"
      LEFT JOIN "Category" c ON c.id=p."categoryId" AND c."storeId"=p."storeId"
      WHERE s."storeId"=${storeId} AND s."createdAt">=${month.start} AND s."createdAt"<${now}
        AND s.status <> 'VOIDED' GROUP BY p.id,c.name ORDER BY total DESC, p.id`,
    prisma.inventory.count({ where: { storeId, quantity: { gt: 0 }, inventoryValue: null } }),
    prisma.procurementOrder.count({ where: { storeId, status: { in: ["APPROVED","PARTIAL"] },
      expectedAt: { lt: new Date(day) } } }),
    prisma.cashSession.count({ where: { storeId, closedAt: { gte: month.start }, difference: { not: 0 } } }),
    prisma.customer.count({ where: { storeId, balance: { gt: 0 } } }),
    prisma.sale.count({ where: { storeId, createdAt: { gte: month.start, lt: now }, status: { in: ["PARTIALLY_RETURNED","RETURNED"] } } }),
  ]);
  const ranked = products.filter(p => p.profit !== null).sort((a,b) => b.profit!.cmp(a.profit!));
  const categories = new Map<string,Prisma.Decimal>();
  for (const p of products) categories.set(p.category,p.total.plus(categories.get(p.category) ?? 0));
  const panel = "min-w-0 rounded-xl border border-border bg-card p-3 sm:p-4 [&_h2]:font-semibold";
  const row = "flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-border py-2";
  const action = "block rounded-lg bg-muted px-3 py-2.5 text-foreground underline underline-offset-4 hover:bg-accent";
  return <main className="mx-auto min-h-screen max-w-[1500px] space-y-4 bg-background p-3 text-sm text-foreground tabular-nums [overflow-wrap:anywhere] sm:p-5 [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-2">
    <header>
      <Link className="inline-flex min-h-10 items-center font-medium text-blue-700 hover:underline" href="/">← Gösterge paneli</Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">İşletme analizi</h1>
        <time dateTime={day} className="text-gray-600">{now.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "long" })}</time>
      </div>
      <p className="mt-1 text-xs leading-5 text-gray-600">Satış hacmine iptaller dahil değildir. İadeler düşülmemiştir. İstanbul saatine göre bugün ve bu ay henüz tamamlanmadı. Tahmini kâr muhasebe sonucu değildir.</p>
    </header>
    <div className="grid gap-3 md:grid-cols-2">
      {([
        ["Haftalık karşılaştırma", [["Son 7 gün", week], ["Önceki 7 gün", priorWeek]]],
        ["Aylık karşılaştırma", [["Bu ay", currentMonth], ["Geçen ay", priorMonth]]],
      ] as const).map(([heading, periods]) => (
        <section key={heading} className="overflow-hidden rounded-xl border border-border bg-card">
          <h2 className="border-b border-border bg-muted px-4 py-3 font-semibold">{heading}</h2>
          <dl className="grid grid-cols-2 divide-x divide-border">
            {periods.map(([label, data]) => (
              <div key={label} className="min-w-0 p-4">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="mt-1 text-lg font-semibold tracking-tight sm:text-xl">{data._sum.total ? money(data._sum.total) : "Satış yok"}</dd>
                <dd className="mt-1 text-xs leading-5 text-muted-foreground">{data._count} satış · Ort. sepet: {data._avg.total ? money(data._avg.total) : "—"}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
    <section className={panel}><h2>Kontrol önerileri</h2>
      <div className="mt-2 grid gap-2 lg:grid-cols-2">
      {missing > 0 && <Link className={action} href="/products/analysis">{missing} stokta değer eksik. Kâr hesabı için maliyetleri inceleyin.</Link>}
      {late > 0 && <Link className={action} href="/purchases/orders">{late} sipariş gecikti. Yeniden siparişten önce teslimatı doğrulayın.</Link>}
      {cash > 0 && <Link className={action} href="/cash">{cash} kapanışta kasa farkı var. Sayım açıklamalarını inceleyin.</Link>}
      {debt > 0 && <Link className={action} href="/customers">{debt} müşteride bakiye var. Tahsilat için vadeleri kontrol edin.</Link>}
      {role === "OWNER" && <Link className={action} href="/accounting/backups">Veri kaybına karşı son yedeği doğrulayın.</Link>}
      <Link className={action} href="/cash/plan">Bütçeyi ve satış hedeflerini gözden geçirin.</Link>
      </div>
    </section>
    <div className="grid items-start gap-3 md:grid-cols-2 2xl:grid-cols-3">
      <section className={panel}>
        <h2 className="mb-2">Bu ay · En yoğun saatler</h2>
        {!hours.length && <p>Bu ay satış yok.</p>}
        {hours.slice(0,5).map(h => (
          <p className={row} key={h.hour}>
            <span>{String(h.hour).padStart(2,"0")}:00 · {h.count} satış</span>
            <strong>{money(h.total)}</strong>
          </p>
        ))}
        <p className="rounded-lg bg-gray-50 p-2">İade içeren satış oranı: {currentMonth._count ? "%" + (100*returns/currentMonth._count).toFixed(1).replace(".", ",") : "—"}</p>
      </section>
      <section className={panel}>
        <h2 className="mb-2">Bu ay · Ödeme yöntemleri</h2>
        {!payments.length && <p>Ödeme kaydı yok.</p>}
        {payments.map(p => (
          <p className={row} key={p.method}>
            <span>{paymentMethodLabel(p.method)}</span>
            <strong>{p._sum.amount ? money(p._sum.amount) : "—"}</strong>
          </p>
        ))}
      </section>
      <section className={panel}>
        <h2 className="mb-2">Bu ay · Güncel kategoriye göre satış</h2>
        {!categories.size && <p>Kategori satış kaydı yok.</p>}
        {[...categories].sort((a,b) => b[1].cmp(a[1])).slice(0,10).map(([name,value]) => (
          <p className={row} key={name}><span>{name}</span><strong>{money(value)}</strong></p>
        ))}
      </section>
      {([["En yüksek satış tutarı",products],["En yüksek tahmini brüt kâr",ranked],
        ["En düşük tahmini brüt kâr",[...ranked].reverse()]] as const).map(([label,list]) =>
        <section key={label} className={panel}><h2 className="mb-2">Bu ay · {label}</h2>
          {list.slice(0,5).map(p => <Link className="block rounded border-t border-gray-100 py-2 hover:bg-blue-50" key={p.id} href={"/products/"+p.id}>
            <span className="font-medium text-blue-800 underline underline-offset-2">{p.name}</span>
            <span className="mt-1 flex flex-wrap justify-between gap-x-2 text-xs leading-5 text-gray-700">
              <span>Satış: {money(p.total)}</span>
              <span>Kâr: {p.profit ? money(p.profit) : "bilinmiyor"}</span>
            </span>
          </Link>)}
          {!list.length && <p>Karşılaştırılabilir kayıt yok.</p>}
        </section>)}
    </div>
  </main>;
}
