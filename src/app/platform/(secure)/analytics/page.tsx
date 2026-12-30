import type { Metadata } from "next";
import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/saas/admin-auth";
import { onboardingFilters, onboardingLabels, platformAnalytics } from "@/lib/saas/platform-analytics";
import { formatPlatformDate, queryPage } from "@/lib/saas/platform-tools";
import { paidBillingEnabled } from "@/lib/saas/commercial-mode";
import { ToolShell, panel, muted, Metric, Empty } from "../tool-shell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Büyüme ve aktivasyon", robots: { index: false, follow: false } };
const money = (minor: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(minor / 100);
const states: Record<string, string> = { ACTIVE: "Aktif", TRIAL: "Deneme", PAST_DUE: "Gecikmiş", SUSPENDED: "Askıda", CANCELED: "Yenilenmeyecek" };

export default async function AnalyticsPage({ searchParams }: {searchParams: Promise<{days?:string; filter?:string; page?:string}>}) {
  const admin = await requirePlatformAdmin();
  const raw = await searchParams;
  const days = raw.days === "7" ? 7 : raw.days === "90" ? 90 : 30;
  const filter = onboardingFilters.find(x=>x===raw.filter) ?? "all";
  const page = queryPage(raw.page);
  const data = await platformAnalytics(new Date(), days, filter, page);
  const url = (day: number, status: string, p=1) => `/platform/analytics?days=${day}&filter=${status}&page=${p}`;
  const max = Math.max(1, ...data.trend.map(x=>x.stores));
  return <ToolShell admin={admin} title="Büyüme ve aktivasyon" description="Platformun müşteri kazanımı, gerçek kullanım ve kurulum eksikleri. Mağazaların satış tutarları gösterilmez.">
    <nav aria-label="Analiz dönemi" className="flex flex-wrap gap-2">{([7,30,90] as const).map(d=><Link aria-current={days===d?"page":undefined} key={d} href={url(d,filter)} className={`rounded-lg border px-4 py-2 text-sm ${days===d?"bg-emerald-700 text-white":"bg-white dark:bg-slate-900"}`}>Son {d} gün</Link>)}</nav>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label="Toplam işletme" value={data.total}/><Metric label="Yeni işletme" value={data.newStores} note={`Son ${days} gün`}/><Metric label="Satış yapan işletme" value={data.activeStores} note={`Son ${days} gün, iptal edilmemiş satış`}/><Metric label="Temel kurulumu tamamlayan" value={data.activated} note="Doğrulanmış OWNER, ürün ve en az bir satış"/>
      <Metric label="Net kayıtlı tahsilat" value={money(data.payments._sum.amountMinor??0)} note={`${data.payments._count._all} terslenmemiş ödeme · son ${days} gün`}/><Metric label="Tahmini aylık paket geliri" value={money(Number(data.monthlyMinor))} note={paidBillingEnabled()?"Süresi geçmemiş ACTIVE paketler; yıllık fiyat / 12. Tahsilat değildir.":"Ücretli mod kapalı; kayıtlı paket fiyatları ödeme beklentisi değildir."}/>
    </div>
    <div className="grid gap-4 xl:grid-cols-2"><section className={panel}><h2 className="text-lg font-semibold">Yeni işletme kayıtları</h2><p className={muted}>Türkiye tarihine göre, kayıt bulunan günler.</p>{data.trend.length===0?<Empty>Bu dönemde yeni kayıt yok.</Empty>:<div className="mt-4 max-h-80 space-y-2 overflow-auto">{data.trend.map(x=><div key={x.day} className="grid grid-cols-[90px_1fr_40px] items-center gap-2 text-xs"><time>{x.day}</time><div className="h-3 rounded bg-slate-100 dark:bg-slate-800"><div className="h-3 rounded bg-emerald-600" style={{width:`${x.stores/max*100}%`}}/></div><span className="text-right font-semibold">{x.stores}</span></div>)}</div>}</section>
    <section className={panel}><h2 className="text-lg font-semibold">Abonelik kayıt durumları</h2><p className={muted}>Kayıtlı durum; erişim süresinden bağımsızdır.</p><dl className="mt-4 divide-y dark:divide-slate-700">{data.groups.map(g=><div key={g.state} className="flex justify-between py-3 text-sm"><dt>{states[g.state]}</dt><dd className="font-semibold">{g.count}</dd></div>)}<div className="flex justify-between py-3 text-sm"><dt>Abonelik kaydı yok</dt><dd className="font-semibold">{data.total-data.groups.reduce((s,g)=>s+g.count,0)}</dd></div></dl></section></div>
    <section className={panel}><h2 className="text-lg font-semibold">İşletme kurulum takip listesi</h2><p className={muted}>Eksik adımlar çakışabilir; POS cihazı kullanmak zorunlu değildir.</p><nav className="my-4 flex flex-wrap gap-2" aria-label="Kurulum filtresi">{onboardingFilters.map(f=><Link key={f} href={url(days,f)} aria-current={f===filter?"page":undefined} className={`rounded-lg border px-3 py-2 text-sm ${f===filter?"bg-emerald-700 text-white":""}`}>{onboardingLabels[f]}{f!=="all"&&` · ${({owner:data.owners,catalog:data.catalog,sale:data.sale,device:data.device})[f]}`}</Link>)}</nav>
    <p className={muted}>{data.queueCount} eşleşen işletme · Sayfa {page}</p><div className="mt-3 space-y-2">{data.queue.length===0?<Empty>Bu sayfada işletme yok.</Empty>:data.queue.map(s=><Link key={s.id} href={`/platform/stores/${encodeURIComponent(s.id)}`} className="flex flex-wrap justify-between gap-2 rounded-xl border p-3 hover:border-emerald-500 dark:border-slate-700"><div><p className="font-semibold">{s.name}</p><p className={muted}>{formatPlatformDate(s.createdAt)} · {Object.entries({owner:s._count.users,catalog:s._count.products,sale:s._count.sales,device:s._count.posDevices}).filter(([,n])=>n===0).map(([k])=>onboardingLabels[k as keyof typeof onboardingLabels]).join(" · ")}</p></div><span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">İşletmeyi incele →</span></Link>)}</div><nav className="mt-4 flex gap-4 text-sm">{page>1&&<Link href={url(days,filter,page-1)}>← Önceki</Link>}{page*25<data.queueCount&&page<1000&&<Link href={url(days,filter,page+1)}>Sonraki →</Link>}</nav></section>
  </ToolShell>;
}
