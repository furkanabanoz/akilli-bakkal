import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { requirePlatformAdmin } from "@/lib/saas/admin-auth";
import { prisma } from "@/lib/prisma";
import { auditActionLabel, queryPage, queryText, formatPlatformDate as date } from "@/lib/saas/platform-tools";
import { ToolShell, panel, control, muted, Empty } from "../tool-shell";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Denetim merkezi",robots:{index:false,follow:false}};
const limit=40;
export default async function AuditPage({searchParams}:{searchParams:Promise<{action?:string;target?:string;days?:string;page?:string}>}){
  const admin=await requirePlatformAdmin();
  const raw=await searchParams;
  const action=queryText(raw.action,80),target=queryText(raw.target,128),page=queryPage(raw.page);
  const days=["7","30","90"].includes(raw.days??"")?raw.days!:"all";
  const where:Prisma.SaasPlatformAuditWhereInput={...(action?{action}:{}),...(target?{targetId:target}:{}),...(days!=="all"?{createdAt:{gte:new Date(new Date().getTime()-Number(days)*86400000)}}:{})};
  const [events,total,actions]=await Promise.all([
    prisma.saasPlatformAudit.findMany({where,orderBy:[{createdAt:"desc"},{id:"desc"}],skip:(page-1)*limit,take:limit,select:{id:true,action:true,targetType:true,targetId:true,createdAt:true,actor:{select:{identitySubject:true}}}}),
    prisma.saasPlatformAudit.count({where}),
    prisma.saasPlatformAudit.groupBy({by:["action"],orderBy:{action:"asc"},take:100}),
  ]);
  const href=(p:number)=>`/platform/audit?${new URLSearchParams({action,target,days,page:String(p)})}`;
  return <ToolShell admin={admin} title="Denetim merkezi" description="Yönetici girişleri ve platform değişiklikleri; kayıtlar burada düzenlenemez veya silinemez.">
    <section className={panel}><form method="get" action="/platform/audit" className="grid items-end gap-3 md:grid-cols-[1fr_1fr_140px_auto]"><label className="space-y-1.5 text-sm"><span className="block">İşlem</span><select name="action" className={control} defaultValue={action}><option value="">Tüm işlemler</option>{action&&!actions.some(a=>a.action===action)&&<option value={action}>{auditActionLabel(action)}</option>}{actions.map(a=><option key={a.action} value={a.action}>{auditActionLabel(a.action)}</option>)}</select></label><label className="space-y-1.5 text-sm"><span className="block">Hedef kimliği (tam eşleşme)</span><input name="target" maxLength={128} defaultValue={target} className={control}/></label><label className="space-y-1.5 text-sm"><span className="block">Dönem</span><select name="days" defaultValue={days} className={control}><option value="all">Tümü</option><option value="7">7 gün</option><option value="30">30 gün</option><option value="90">90 gün</option></select></label><button className="rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white">Filtrele</button></form><div className="mt-4 flex justify-between gap-2"><p className={muted}>{total} kayıt</p><Link href="/platform/audit" className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">Filtreleri temizle</Link></div></section>
    <section className={panel}>{!events.length?<Empty>Bu koşullara uyan denetim kaydı bulunamadı.</Empty>:<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b dark:border-slate-700"><tr><th className="p-3">Zaman (TR)</th><th className="p-3">İşlem</th><th className="p-3">Yönetici</th><th className="p-3">Hedef</th></tr></thead><tbody>{events.map(e=><tr key={e.id} className="border-b last:border-0 dark:border-slate-800"><td className="whitespace-nowrap p-3">{date(e.createdAt,true)}</td><td className="p-3"><p className="font-medium">{auditActionLabel(e.action)}</p><p className="break-all text-xs text-slate-500">{e.action}</p></td><td className="break-all p-3">{e.actor.identitySubject}</td><td className="p-3"><p>{e.targetType}</p><Link className="break-all text-xs text-emerald-700 dark:text-emerald-400" href={`/platform/audit?target=${encodeURIComponent(e.targetId)}`}>{e.targetId}</Link></td></tr>)}</tbody></table></div>}<div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm"><span>Sayfa {page} / {Math.max(1,Math.ceil(total/limit))}</span><div className="flex gap-2">{page>1&&<Link href={href(page-1)} className="rounded-lg border px-3 py-2">Önceki</Link>}{page*limit<total&&<Link href={href(page+1)} className="rounded-lg border px-3 py-2">Sonraki</Link>}</div></div></section>
  </ToolShell>;
}
