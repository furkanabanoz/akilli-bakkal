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
  const panel = "min-w-0 space-y-2 rounded-xl border bg-background p-4";
  return <main className="mx-auto max-w-6xl space-y-4 p-4 text-foreground">
    <Link href="/">← Gösterge paneli</Link>
    <h1 className="text-xl font-semibold">İşletme analizi · {day}</h1>
    <p className="text-sm">İstanbul saatiyle, iptaller hariç ve iadeler düşülmeden satış hacmi. Bugün ve bu ay henüz tamamlanmadı. Kâr tahmini muhasebe sonucu değildir.</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {([["Son 7 gün",week],["Önceki 7 gün",priorWeek],["Bu ay",currentMonth],["Geçen ay",priorMonth]] as const).map(([label,data]) =>
        <section key={label} className={panel}><h2>{label}</h2><strong>{data._sum.total ? money(data._sum.total) : "Satış yok"}</strong>
          <p>{data._count} satış · Ort. {data._avg.total ? money(data._avg.total) : "—"}</p></section>)}
    </div>
    <section className={panel}><h2 className="font-semibold">Kontrol önerileri</h2>
      {missing > 0 && <Link className="block underline" href="/products/analysis">{missing} stokta değer eksik. Kâr hesabı için maliyetleri inceleyin.</Link>}
      {late > 0 && <Link className="block underline" href="/purchases/orders">{late} sipariş gecikti. Yeniden siparişten önce teslimatı doğrulayın.</Link>}
      {cash > 0 && <Link className="block underline" href="/cash">{cash} kapanışta kasa farkı var. Sayım açıklamalarını inceleyin.</Link>}
      {debt > 0 && <Link className="block underline" href="/customers">{debt} müşteride bakiye var. Tahsilat için vadeleri kontrol edin.</Link>}
      {role === "OWNER" && <Link className="block underline" href="/accounting/backups">Veri kaybına karşı son yedeği doğrulayın.</Link>}
      <Link className="block underline" href="/cash/plan">Bütçeyi ve satış hedeflerini gözden geçirin.</Link>
    </section>
    <div className="grid gap-3 md:grid-cols-2">
      <section className={panel}><h2>Bu ay · En yoğun saatler</h2>
        {hours.slice(0,5).map(h => <p key={h.hour}>{h.hour}:00 · {h.count} satış · {money(h.total)}</p>)}
        <p>İade içeren satış oranı: {currentMonth._count ? "%" + (100*returns/currentMonth._count).toFixed(1) : "—"}</p>
        {payments.map(p => <p key={p.method}>{p.method}: {p._sum.amount && money(p._sum.amount)}</p>)}
      </section>
      <section className={panel}><h2>Bu ay · Güncel kategoriye göre satış</h2>
        {[...categories].sort((a,b) => b[1].cmp(a[1])).slice(0,10).map(([name,value]) => <p key={name}>{name} · {money(value)}</p>)}
      </section>
      {([["En yüksek satış tutarı",products],["En yüksek tahmini brüt kâr",ranked],
        ["En düşük tahmini brüt kâr",[...ranked].reverse()]] as const).map(([label,list]) =>
        <section key={label} className={panel}><h2>Bu ay · {label}</h2>
          {list.slice(0,5).map(p => <Link className="block underline" key={p.id} href={"/products/"+p.id}>
            {p.name} · {money(p.total)} · Kâr {p.profit ? money(p.profit) : "bilinmiyor"}</Link>)}
          {!list.length && <p>Karşılaştırılabilir kayıt yok.</p>}
        </section>)}
    </div>
  </main>;
}
