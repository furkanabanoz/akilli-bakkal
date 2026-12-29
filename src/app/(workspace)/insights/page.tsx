import { requireCommercialFeature } from "@/lib/saas/tenant-access";
import { paymentMethodLabel } from "@/lib/payment-labels";
import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { monthWindow } from "@/lib/monthly-plan";
import { getFinancialSalesTotals } from "@/lib/accounting/report-totals";
import {
  getProductProfitability,
  summarizeCategoryProfitability,
} from "@/lib/smart-assistant/profitability";

type Total = { count: number; total: Prisma.Decimal };
const currency = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const money = (value: Prisma.Decimal) => currency.format(value.toNumber());

export default async function Insights({
  searchParams,
}: {
  searchParams: Promise<{ profitPage?: string }>;
}) {
  const params = await searchParams;
  const requestedPage = typeof params.profitPage === "string" &&
    /^[1-9][0-9]{0,5}$/.test(params.profitPage)
    ? Number(params.profitPage) : 1;
  const { storeId, role } = await requireWorkspaceRole(["OWNER","MANAGER"], "/insights");
  await requireCommercialFeature(storeId, "REPORTS");
  const now = new Date();
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(now);
  const today = new Date(day + "T00:00:00+03:00");
  const ago = (days: number) => new Date(today.getTime() - days * 86400000);
  const month = monthWindow(day.slice(0,7))!;
  const previous = monthWindow(month.previous)!;
  const period = async (start: Date, end: Date) =>
    prisma.$transaction(async (tx) => {
      const financial = await getFinancialSalesTotals(
        tx, storeId, start, end,
      );
      const activity = await tx.sale.aggregate({
        where: {
          storeId,
          status: { not: "VOIDED" },
          createdAt: { gte: start, lt: end },
        },
        _count: true,
        _avg: { total: true },
      });
      return { ...activity, financial };
    }, { isolationLevel: "RepeatableRead" });
  const [week, priorWeek, currentMonth, priorMonth, hours, payments, products, missing, late, cash, debt, returns] = await Promise.all([
    period(ago(6),now), period(ago(13),ago(6)), period(month.start,now), period(previous.start,month.start),
    prisma.$queryRaw<(Total & { hour: number })[]>`
      SELECT EXTRACT(hour FROM "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Istanbul')::int AS hour,
        count(*)::int AS count, sum(total) AS total FROM "Sale"
      WHERE "storeId"=${storeId} AND "createdAt">=${month.start} AND "createdAt"<${now} AND status <> 'VOIDED'
      GROUP BY 1 ORDER BY count DESC, hour`,
    prisma.salePayment.groupBy({ by: ["method"], where: { storeId, sale: { storeId, status: { not: "VOIDED" },
      createdAt: { gte: month.start, lt: now } } }, _sum: { amount: true } }),
    getProductProfitability(storeId, month.start, now),
    prisma.inventory.count({ where: { storeId, quantity: { gt: 0 }, inventoryValue: null } }),
    prisma.procurementOrder.count({ where: { storeId, status: { in: ["APPROVED","PARTIAL"] },
      expectedAt: { lt: new Date(day) } } }),
    prisma.cashSession.count({ where: { storeId, closedAt: { gte: month.start }, difference: { not: 0 } } }),
    prisma.customer.count({ where: { storeId, balance: { gt: 0 } } }),
    prisma.sale.count({ where: { storeId, createdAt: { gte: month.start, lt: now }, status: { in: ["PARTIALLY_RETURNED","RETURNED"] } } }),
  ]);
  const ranked = products.filter(p => p.grossProfit !== null)
    .sort((a,b) => b.grossProfit!.cmp(a.grossProfit!));
  const categories = summarizeCategoryProfitability(products);
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(
    Math.max(products.length, categories.length) / pageSize
  ));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * pageSize;
  const unknownCosts = products.filter(p => p.grossProfit === null).length;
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
      <p className="mt-1 text-xs leading-5 text-gray-600">Haftalık ve aylık net satış ile brüt kâr, muhasebeleştirilmiş kayıtlar ve eski satış kayıtları üzerinden iadeler dahil, KDV hariç hesaplanır. Satış adedi ve ortalama sepet, iptal edilmemiş satış fişlerini esas alır; ortalama sepet KDV dahildir ve iadeler düşülmemiştir. Saatlik satış ve ödeme yöntemi göstergeleri de iadeler düşülmeden gösterilir. Ürün ve kategori analizinde satış ve iade satırları kendi kayıt tarihlerinde, KDV hariç hesaplanır. Kategoriler güncel sınıflandırmadır. Brüt kâr işletmenin giderler sonrası net kârı değildir. İptaller ters kayıt tarihinde değerlendirilir. Fiş yuvarlamaları ve muhasebe kayıt tarihleri nedeniyle muhasebe raporundan farklılık olabilir. Bugün ve bu ay henüz tamamlanmamıştır.</p>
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
                <dd className="mt-1 text-lg font-semibold tracking-tight sm:text-xl">{money(data.financial.netSales)}</dd>
                <dd className="text-xs text-muted-foreground">Net satış · KDV hariç</dd>
                <dd className="mt-2 text-sm font-medium">
                  Brüt kâr: {data.financial.unknownCostCount === 0
                    ? money(data.financial.grossProfit)
                    : "Maliyet eksik"}
                </dd>
                {data.financial.unknownCostCount > 0 && (
                  <dd className="mt-1 text-xs text-muted-foreground">
                    {data.financial.unknownCostCount} maliyet kaydı eksik.
                  </dd>
                )}
                <dd className="mt-1 text-xs leading-5 text-muted-foreground">{data._count} satış · Ort. fiş (iade öncesi): {data._avg.total ? money(data._avg.total) : "—"}</dd>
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
        <h2 className="mb-2">Bu ay · En yoğun satış saatleri (iade öncesi)</h2>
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
        <h2 className="mb-2">Bu ay · Satış ödeme yöntemleri (iade öncesi)</h2>
        {!payments.length && <p>Ödeme kaydı yok.</p>}
        {payments.map(p => (
          <p className={row} key={p.method}>
            <span>{paymentMethodLabel(p.method)}</span>
            <strong>{p._sum.amount ? money(p._sum.amount) : "—"}</strong>
          </p>
        ))}
      </section>
      <section className={panel}>
        <h2 className="mb-2">Bu ay · Kategori kârlılığı</h2>
        {!categories.length && <p>Kategori satış kaydı yok.</p>}
        {categories.slice(offset, offset + pageSize).map(category => (
          <div className="space-y-1 border-t py-2" key={category.id}>
            <strong>{category.name}</strong>
            <p className="flex flex-wrap justify-between gap-2 text-xs">
              <span>Net satış: {money(category.revenue)}</span>
              <span>Brüt kâr: {category.grossProfit !== null
                ? money(category.grossProfit) : "Maliyet eksik"}</span>
            </p>
            <p className="text-xs text-muted-foreground">
              Marj: {category.marginPercent !== null
                ? "%" + category.marginPercent.toFixed(1) : "Hesaplanamadı"}
            </p>
          </div>
        ))}
      </section>
      {([["En yüksek net satış",products],["En yüksek brüt kâr",ranked],
        ["En düşük brüt kâr",[...ranked].reverse()]] as const).map(([label,list]) =>
        <section key={label} className={panel}><h2 className="mb-2">Bu ay · {label}</h2>
          {list.slice(offset, offset + pageSize).map(p => <Link className="block rounded border-t border-gray-100 py-2 hover:bg-blue-50" key={p.id} href={"/products/"+p.id}>
            <span className="font-medium text-blue-800 underline underline-offset-2">{p.name}</span>
            <span className="mt-1 flex flex-wrap justify-between gap-x-2 text-xs leading-5 text-gray-700">
              <span>Net satış: {money(p.revenue)}</span>
              <span>Brüt kâr: {p.grossProfit !== null ? money(p.grossProfit) : "bilinmiyor"}</span>
            </span>
          </Link>)}
          {list.length <= offset && <p>Bu sayfada karşılaştırılabilir kayıt yok.</p>}
        </section>)}
    </div>
    <section className={panel}>
      <h2>Kârlılık veri kapsamı</h2>
      <p className="mt-2 text-muted-foreground">
        {products.length} ürün · {categories.length} kategori ·
        {" "}{unknownCosts} üründe maliyet eksik veya geçersiz.
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Kategori toplamları bütün ürünlerden hesaplanır; sayfalama yalnızca gösterimi sınırlar.
      </p>
      <nav aria-label="Kârlılık sayfaları" className="mt-3 flex flex-wrap items-center justify-between gap-3">
        {page > 1
          ? <Link className={action} href={`/insights?profitPage=${page - 1}`}>Önceki</Link>
          : <span className="text-muted-foreground">Önceki</span>}
        <span>Sayfa {page} / {totalPages}</span>
        {page < totalPages
          ? <Link className={action} href={`/insights?profitPage=${page + 1}`}>Sonraki</Link>
          : <span className="text-muted-foreground">Sonraki</span>}
      </nav>
    </section>
  </main>;
}
