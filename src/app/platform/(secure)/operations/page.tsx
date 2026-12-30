import type { Metadata } from "next";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requirePlatformAdmin } from "@/lib/saas/admin-auth";
import { prisma } from "@/lib/prisma";
import { serviceDeskEnabled } from "@/lib/saas/service-desk";
import { paidBillingEnabled, commercialEnforcementEnabled } from "@/lib/saas/commercial-mode";
import { formatPlatformDate as date } from "@/lib/saas/platform-tools";
import { ToolShell, panel, muted, Metric, Empty } from "../tool-shell";
import SessionsForm from "./sessions-form";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Operasyon ve güvenlik",robots:{index:false,follow:false}};
async function checkDatabase(){
  const started=performance.now();
  await prisma.$queryRaw`SELECT 1`;
  return Math.round(performance.now()-started);
}
export default async function OperationsPage(){
  const admin=await requirePlatformAdmin();
  const now=new Date();
  const latency=await checkDatabase();
  const [sessions,sessionCount,activeAdmins,devices,offlineReviews,ownerless,reviewStores]=await Promise.all([
    prisma.saasPlatformSession.findMany({where:{adminId:admin.id,expiresAt:{gt:now}},orderBy:[{createdAt:"desc"},{id:"desc"}],take:50,select:{id:true,createdAt:true,expiresAt:true}}),
    prisma.saasPlatformSession.count({where:{adminId:admin.id,expiresAt:{gt:now}}}),
    prisma.saasPlatformAdmin.count({where:{active:true}}),
    prisma.posDevice.count({where:{revokedAt:null,enrolledAt:{not:null}}}),
    prisma.offlineReceipt.count({where:{state:"REVIEW",reviewedAt:null}}),
    prisma.store.count({where:{users:{none:{role:"OWNER",active:true}}}}),
    prisma.store.findMany({where:{OR:[{users:{none:{role:"OWNER",active:true}}},{offlineReceipts:{some:{state:"REVIEW",reviewedAt:null}}}]},orderBy:[{name:"asc"},{id:"asc"}],take:30,select:{id:true,name:true,_count:{select:{users:{where:{role:"OWNER",active:true}},offlineReceipts:{where:{state:"REVIEW",reviewedAt:null}}}}}}),
  ]);
  return <ToolShell admin={admin} title="Operasyon ve güvenlik" description="Canlı platform kontrolü, destek öncelikleri ve kendi yönetici oturumlarınız.">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Veritabanı bağlantısı" value="Erişilebilir" note={`Tek sorgu: ${latency} ms · geçmiş uptime ölçümü değil`}/><Metric label="Aktif platform yöneticisi" value={activeAdmins}/><Metric label="Eşleşmiş POS cihazı" value={devices}/><Metric label="İnceleme bekleyen offline işlem" value={offlineReviews}/></div>
    <section className={panel}><h2 className="text-lg font-semibold">Platform yapılandırması</h2><p className={"mt-1 "+muted}>Canlı sunucunun o anda uyguladığı durum. Gizli değerler gösterilmez veya değiştirilmez.</p><dl className="mt-4 divide-y dark:divide-slate-700">{[["Platform girişi","Etkin"],["Ücretli abonelik ve tahsilat",paidBillingEnabled()?"Etkin":"Kapalı"],["Abonelik erişim kısıtlaması",commercialEnforcementEnabled()?"Etkin":"Kapalı"],["Banka tahsilat hesabı",process.env.SAAS_BANK_ACCOUNT_NAMESPACE?"Yapılandırılmış":"Yapılandırılmamış"],["Uygulama içi destek ve duyuru",serviceDeskEnabled()?"Etkin":"Kapalı"],["E-posta gönderim yapılandırması",process.env.RESEND_API_KEY&&process.env.EMAIL_FROM?"Değerler mevcut; teslimat sınanmadı":"Eksik veya kapalı"],["Otomatik kart tahsilatı","Bağlı sağlayıcı yok"],["Otomatik e-fatura","Bağlı sağlayıcı yok"],["Merkezi yedekleme servisi","Bu ekrandan doğrulanmıyor"]].map(([label,value])=><div key={label} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl><p className={muted}>Son kontrol: {date(now,true)} (Türkiye saati). Yedekleme, dağıtım ve harici servis sağlığı bu tek sorguyla doğrulanmaz.</p></section>
    <section className={panel}><h2 className="text-lg font-semibold">Destek sırası</h2><p className={muted}>{ownerless} işletmede aktif işletme sahibi yok · {offlineReviews} offline işlem inceleme bekliyor. En fazla 30 ilgili işletme.</p><div className="mt-4 space-y-2">{reviewStores.length===0?<Empty>Bu iki kontrol kapsamında bekleyen destek konusu yok.</Empty>:reviewStores.map(store=><Link key={store.id} href={`/platform/stores/${encodeURIComponent(store.id)}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm hover:border-emerald-500 dark:border-slate-700"><div><p className="font-semibold">{store.name}</p><p className={muted}>{store._count.users===0?"Aktif işletme sahibi yok · ":""}{store._count.offlineReceipts} bekleyen offline işlem</p></div><span className="font-medium text-emerald-700 dark:text-emerald-400">İncele →</span></Link>)}</div></section>
    <section className={panel}><div className="flex flex-wrap justify-between gap-2"><div><h2 className="text-lg font-semibold">Yönetici oturumlarım</h2><p className={muted}>{sessionCount} geçerli oturum · En fazla 50 gösterilir.</p></div><Link href="/platform/audit" className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">Giriş geçmişi →</Link></div><div className="my-4 space-y-2">{sessions.map(s=><div key={s.id} className="flex flex-wrap justify-between gap-2 rounded-xl border p-3 text-sm dark:border-slate-700"><div><p className="font-semibold">{s.id===admin.sessionId?"Bu oturum":"Diğer oturum"}</p><p className={muted}>Başlangıç: {date(s.createdAt,true)} · Bitiş: {date(s.expiresAt,true)}</p></div>{s.id===admin.sessionId&&<span className="self-center rounded-full bg-emerald-100 px-3 py-1 text-xs text-emerald-900">Geçerli</span>}</div>)}</div>{sessionCount>1?<SessionsForm requestId={randomUUID()}/>:<p className={muted}>Kapatılabilecek başka geçerli oturum görünmüyor.</p>}</section>
  </ToolShell>;
}
