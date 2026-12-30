import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/lib/saas/admin-auth";
import { prisma } from "@/lib/prisma";
import { commercialEnforcementEnabled, paidBillingEnabled } from "@/lib/saas/commercial-mode";
import { tenantAccess } from "@/lib/saas/tenant-policy";
import { parseEntitlements } from "@/lib/saas/billing-policy";
import { formatPlatformDate as date, quotaState } from "@/lib/saas/platform-tools";
import { ToolShell, Metric, Empty, panel, muted } from "../../tool-shell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "İşletme detayları", robots: { index: false, follow: false } };
const modules: Record<string,string> = { POS: "Satış noktası", INVENTORY: "Stok", CUSTOMERS: "Müşteriler", SUPPLIERS: "Tedarikçiler", CASH: "Kasa", ACCOUNTING: "Muhasebe", REPORTS: "Raporlar", SMART_ASSISTANT: "Akıllı Asistan" };
const status: Record<string,string> = { TRIAL:"Deneme", ACTIVE:"Aktif", PAST_DUE:"Gecikmiş", CANCELED:"Yenilenmeyecek", SUSPENDED:"Askıda" };
const roles: Record<string,string> = { OWNER:"İşletme sahibi", MANAGER:"Yönetici", CASHIER:"Kasiyer" };
const money = (minor: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(minor / 100);
function Quota({ label, used, maximum }: {label:string;used:number;maximum:number|null}) {
  const quota = quotaState(used, maximum);
  return <div className="space-y-2"><div className="flex flex-wrap justify-between gap-2 text-sm"><span>{label}</span><strong>{maximum === null ? `${used} · Sınırsız` : quota.label}</strong></div>{quota.percent !== null && <div role="progressbar" aria-label={label} aria-valuenow={Math.min(quota.percent,100)} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div className={`h-full rounded-full ${quota.level === "full" ? "bg-rose-600" : quota.level === "near" ? "bg-amber-500" : "bg-emerald-600"}`} style={{width:`${Math.min(100,quota.percent)}%`}}/></div>}{quota.level !== "normal" && <p className="text-xs text-amber-800 dark:text-amber-300">{quota.level === "full" ? "Sınıra ulaşıldı veya aşıldı." : "Paket sınırına yaklaşıldı."}</p>}</div>;
}
export default async function StoreDetails({ params }: { params: Promise<{id:string}> }) {
  const admin = await requirePlatformAdmin();
  const {id} = await params;
  if (!/^[A-Za-z0-9_:-]{1,128}$/.test(id)) notFound();
  const store = await prisma.store.findUnique({where:{id},select:{id:true,name:true,createdAt:true,saasLegacyAccess:true,
    _count:{select:{users:{where:{active:true}},products:true,posDevices:{where:{revokedAt:null}},offlineReceipts:{where:{state:"REVIEW",reviewedAt:null}}}},
    saasSubscription:{select:{id:true,state:true,accessUntil:true,graceUntil:true,price:{select:{amountMinor:true,interval:true,version:true,entitlements:true,plan:{select:{name:true}}}},payments:{orderBy:[{receivedAt:"desc"},{id:"desc"}],take:15,select:{id:true,receivedAt:true,periodEnd:true,amountMinor:true,reversal:{select:{createdAt:true}}}}}},
  }});
  if (!store) notFound();
  const [staff, devices, lastSale, lastReceipt] = await Promise.all([
    prisma.user.groupBy({by:["role","active","emailVerified"],where:{storeId:id},_count:{_all:true}}),
    prisma.posDevice.findMany({where:{storeId:id},orderBy:[{lastSeenAt:{sort:"desc",nulls:"last"}},{id:"asc"}],take:30,select:{id:true,name:true,enrolledAt:true,lastSeenAt:true,revokedAt:true}}),
    prisma.sale.findFirst({where:{storeId:id},orderBy:{createdAt:"desc"},select:{createdAt:true}}),
    prisma.offlineReceipt.findFirst({where:{storeId:id},orderBy:{receivedAt:"desc"},select:{receivedAt:true}}),
  ]);
  const ss=store.saasSubscription;
  const access=tenantAccess(commercialEnforcementEnabled(),{saasLegacyAccess:store.saasLegacyAccess,subscription:ss && {...ss,entitlements:ss.price.entitlements}});
  let configured=null; try { if(ss) configured=parseEntitlements(ss.price.entitlements); } catch { /* malformed historical plan is shown as invalid, never as permitted */ }
  const configuredInvalid=!!ss && !configured;
  const ownerCount=staff.filter(s=>s.role==="OWNER" && s.active).reduce((sum,s)=>sum+s._count._all,0);
  const roleStats=Object.entries(roles).map(([role,label])=>({label,active:staff.filter(s=>s.role===role&&s.active).reduce((sum,s)=>sum+s._count._all,0),inactive:staff.filter(s=>s.role===role&&!s.active).reduce((sum,s)=>sum+s._count._all,0),unverified:staff.filter(s=>s.role===role&&s.active&&!s.emailVerified).reduce((sum,s)=>sum+s._count._all,0)}));
  return <ToolShell admin={admin} title={store.name} description={`İşletme kaydı: ${date(store.createdAt)} · Kimlik: ${store.id}`}>
    <div className="flex flex-wrap gap-2"><Link href={`/platform?q=${encodeURIComponent(store.id)}#tenants`} className="rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white">Aboneliği yönet</Link><Link href={`/platform/audit?target=${encodeURIComponent(ss?.id ?? store.id)}`} className="rounded-xl border px-4 py-2.5 text-sm font-semibold">İlgili denetim kayıtları</Link></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Aktif kullanıcı" value={store._count.users}/><Metric label="Toplam ürün" value={store._count.products} note="Pasif ürünler dahil"/><Metric label="İptal edilmemiş POS cihazı" value={store._count.posDevices}/><Metric label="İnceleme bekleyen offline işlem" value={store._count.offlineReceipts}/></div>
    {(ownerCount===0 || configuredInvalid || store._count.offlineReceipts>0) && <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><h2 className="font-semibold">Dikkat gerektiren konular</h2><ul className="mt-2 list-disc space-y-1 pl-5">{ownerCount===0 && <li>Aktif işletme sahibi bulunamadı.</li>}{configuredInvalid && <li>Paket hakları geçersiz; yapılandırma kontrol edilmeli.</li>}{store._count.offlineReceipts>0 && <li>İşletmenin kendi POS inceleme ekranında bekleyen işlemleri kontrol etmesi gerekiyor.</li>}</ul></section>}
    <div className="grid gap-4 xl:grid-cols-2"><section className={panel}><h2 className="text-lg font-semibold">Erişim ve paket</h2><dl className="mt-4 grid grid-cols-2 gap-3 text-sm"><dt>Gerçek erişim</dt><dd className="font-semibold">{access.mode==="FULL"?"Tam erişim":"Salt okunur"}</dd><dt>Uygulanan politika</dt><dd>{access.source==="DISABLED"?"Abonelik kısıtlaması kapalı":access.source==="LEGACY"?"Eski işletme erişimi":access.source==="SUBSCRIPTION"?"Abonelik":access.source==="UNENROLLED"?"Abonelik yok":"Geçersiz yapılandırma"}</dd><dt>Abonelik</dt><dd>{ss?status[ss.state]:"Atanmadı"}</dd><dt>Paket</dt><dd>{ss?`${ss.price.plan.name} · v${ss.price.version}`:"—"}</dd><dt>Fiyat</dt><dd>{ss?`${money(ss.price.amountMinor)} / ${ss.price.interval==="MONTH"?"ay":"yıl"}`:"—"}</dd><dt>Dönem sonu</dt><dd>{date(ss?.accessUntil??null)}</dd><dt>Ek süre sonu</dt><dd>{date(ss?.graceUntil??null)}</dd></dl>{!paidBillingEnabled()&&<p className={"mt-4 "+muted}>Ücretli abonelik ve tahsilat kapalıdır.</p>}</section>
    <section className={panel}><h2 className="text-lg font-semibold">Kullanım ve paket kapasitesi</h2><p className={"mt-1 "+muted}>{access.mode==="FULL" && access.entitlements?"Uygulanan sınırlar":"Kayıtlı paket bilgisi; erişim kısıtlaması kapalıysa kota uygulanmaz. Salt okunur erişimde yeni kayıt yapılamaz."}</p>{configuredInvalid?<p className="mt-4 text-amber-700">Paket hakları okunamadı.</p>:<div className="mt-5 space-y-5"><Quota label="Kullanıcı" used={store._count.users} maximum={configured?.maxUsers??null}/><Quota label="Ürün" used={store._count.products} maximum={configured?.maxProducts??null}/><div className="flex flex-wrap gap-2">{(configured?.modules??(access.mode==="FULL"?Object.keys(modules):[])).map(module=><span key={module} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-slate-800">{modules[module]}</span>)}</div>{configured && access.source!=="SUBSCRIPTION"&&<p className={muted}>Gösterilen sınırlar kayıtlı pakete aittir, şu an uygulanmıyor.</p>}</div>}</section></div>
    <section className={panel}><h2 className="text-lg font-semibold">Personel durumu</h2><p className={muted}>Yetki grupları ve hesap doğrulama özeti; parola ve kişisel iletişim bilgileri gösterilmez.</p><div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b dark:border-slate-700"><tr><th className="p-2">Rol</th><th className="p-2">Aktif</th><th className="p-2">Pasif</th><th className="p-2">Aktif, e-posta onaysız</th></tr></thead><tbody>{roleStats.map(r=><tr key={r.label} className="border-b last:border-0 dark:border-slate-800"><th className="p-2 font-medium">{r.label}</th><td className="p-2">{r.active}</td><td className="p-2">{r.inactive}</td><td className="p-2">{r.unverified}</td></tr>)}</tbody></table></div></section>
    <section className={panel}><h2 className="text-lg font-semibold">POS ve kullanım teşhisi</h2><p className={"mt-1 "+muted}>Son satış: {date(lastSale?.createdAt??null,true)} · Son offline alımı: {date(lastReceipt?.receivedAt??null,true)}</p><div className="mt-4 space-y-2">{devices.length===0?<Empty>Bu işletmede kişisel POS cihazı kaydı yok.</Empty>:devices.map(d=><div key={d.id} className="flex flex-wrap justify-between gap-2 rounded-xl border p-3 text-sm dark:border-slate-700"><div><p className="font-medium">{d.name}</p><p className={muted}>Son bağlantı: {date(d.lastSeenAt,true)}</p></div><span className="self-center rounded-full bg-slate-100 px-3 py-1 text-xs dark:bg-slate-800">{d.revokedAt?"İptal edildi":d.enrolledAt?"Eşleştirildi":"Eşleştirme bekliyor"}</span></div>)}</div><p className={"mt-3 "+muted}>En fazla 30 cihaz gösterilir. Bu ekran cihaz anahtarı veya işlem içeriğini açmaz.</p></section>
    <section className={panel}><h2 className="text-lg font-semibold">Abonelik tahsilatları</h2><p className={muted}>Son 15 platform ödemesi; işletmenin satış cirosu değildir.</p><div className="mt-3 space-y-2">{!ss?.payments.length?<Empty>Abonelik tahsilatı yok.</Empty>:ss.payments.map(p=><div key={p.id} className="flex flex-wrap justify-between gap-2 border-b py-3 last:border-0 dark:border-slate-700"><div><p className="text-sm font-medium">{date(p.receivedAt)} · Dönem sonu: {date(p.periodEnd)}</p><p className={muted}>{p.reversal?"Terslendi":"Kaydedildi"}</p></div><strong>{money(p.amountMinor)}</strong></div>)}</div></section>
  </ToolShell>;
}
