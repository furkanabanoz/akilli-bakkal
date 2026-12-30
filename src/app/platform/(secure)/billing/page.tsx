import type { Metadata } from "next";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { requirePlatformAdmin } from "@/lib/saas/admin-auth";
import { prisma } from "@/lib/prisma";
import { formatPlatformDate as date, queryPage, queryText } from "@/lib/saas/platform-tools";
import { ToolShell, Metric, panel, control, muted, Empty } from "../tool-shell";
import MutationForm from "../mutation-form";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Tahsilat merkezi",robots:{index:false,follow:false}};
const limit=30;
const money=(minor:number)=>new Intl.NumberFormat("tr-TR",{style:"currency",currency:"TRY"}).format(minor/100);
export default async function BillingPage({searchParams}:{searchParams:Promise<{q?:string;days?:string;status?:string;page?:string}>}){
  const admin=await requirePlatformAdmin();
  const raw=await searchParams;
  const q=queryText(raw.q),page=queryPage(raw.page);
  const days=["7","30","90","365"].includes(raw.days??"")?raw.days!:"all";
  const status=raw.status==="recorded"||raw.status==="reversed"?raw.status:"all";
  const scope:Prisma.SaasPaymentWhereInput={...(q?{subscription:{store:{OR:[{name:{contains:q,mode:"insensitive"}},{id:q}]}}}:{}),...(days!=="all"?{receivedAt:{gte:new Date(new Date().getTime()-Number(days)*86400000)}}:{})};
  const where:Prisma.SaasPaymentWhereInput={...scope,...(status==="recorded"?{reversal:null}:status==="reversed"?{reversal:{isNot:null}}:{})};
  const [records,total,gross,net,reversed]=await prisma.$transaction([
    prisma.saasPayment.findMany({where,orderBy:[{receivedAt:"desc"},{id:"desc"}],skip:(page-1)*limit,take:limit,select:{id:true,amountMinor:true,receivedAt:true,periodStart:true,periodEnd:true,bankReference:true,reversal:{select:{createdAt:true,reason:true}},subscription:{select:{store:{select:{id:true,name:true}}}},price:{select:{version:true,interval:true,plan:{select:{name:true}}}}}}),
    prisma.saasPayment.count({where}),prisma.saasPayment.aggregate({where:scope,_sum:{amountMinor:true}}),
    prisma.saasPayment.aggregate({where:{...scope,reversal:null},_sum:{amountMinor:true}}),
    prisma.saasPayment.aggregate({where:{...scope,reversal:{isNot:null}},_sum:{amountMinor:true}}),
  ],{isolationLevel:"RepeatableRead"});
  const href=(p:number)=>`/platform/billing?${new URLSearchParams({q,days,status,page:String(p)})}`;
  return <ToolShell admin={admin} title="Tahsilat merkezi" description="Platforma ait banka tahsilatları ve ters kayıtlar. İşletmelerin kendi POS satışları bu hesaplara dahil değildir.">
    <div className="grid gap-3 sm:grid-cols-3"><Metric label="Brüt kayıtlı tahsilat" value={money(gross._sum.amountMinor??0)}/><Metric label="Terslenen kayıtlar" value={money(reversed._sum.amountMinor??0)}/><Metric label="Net kayıtlı tahsilat" value={money(net._sum.amountMinor??0)} note="İşletme ve dönem filtresine göre; durum filtresi yalnız listeyi etkiler."/></div>
    <section className={panel}><form method="get" action="/platform/billing" className="grid items-end gap-3 md:grid-cols-[1fr_150px_150px_auto]"><label className="space-y-1.5 text-sm"><span className="block">İşletme</span><input name="q" defaultValue={q} maxLength={100} placeholder="İşletme adı veya kimliği" className={control}/></label><label className="space-y-1.5 text-sm"><span className="block">Tahsilat tarihi</span><select name="days" defaultValue={days} className={control}><option value="all">Tümü</option>{[7,30,90,365].map(d=><option key={d} value={d}>Son {d} gün</option>)}</select></label><label className="space-y-1.5 text-sm"><span className="block">Kayıt durumu</span><select name="status" defaultValue={status} className={control}><option value="all">Tümü</option><option value="recorded">Kaydedildi</option><option value="reversed">Terslendi</option></select></label><button className="rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white">Filtrele</button></form><div className="mt-4 flex flex-wrap justify-between gap-2 text-sm"><span>{total} kayıt</span><Link href="/platform#tenants" className="font-semibold text-emerald-700 dark:text-emerald-400">Yeni tahsilat kaydı →</Link></div></section>
    <section className="space-y-3">{!records.length?<Empty>Filtreye uyan tahsilat yok.</Empty>:records.map(r=><details key={r.id} className={panel}><summary className="cursor-pointer"><span className="flex flex-wrap justify-between gap-3"><span><strong>{r.subscription.store.name}</strong><span className={"block "+muted}>{date(r.receivedAt)} · {r.price.plan.name} · v{r.price.version}</span></span><span className="text-right"><strong>{money(r.amountMinor)}</strong><span className={"block "+muted}>{r.reversal?"Terslendi":"Kaydedildi"}</span></span></span></summary><div className="mt-4 space-y-3 border-t pt-4 dark:border-slate-700"><p className="text-sm">Dönem: {date(r.periodStart)} – {date(r.periodEnd)}</p><p className="break-all text-sm">Banka referansı: {r.bankReference}</p><Link className="text-sm font-semibold text-emerald-700 dark:text-emerald-400" href={`/platform/stores/${encodeURIComponent(r.subscription.store.id)}`}>İşletmeyi incele →</Link>{r.reversal?<p className="break-words text-sm">Tersleme: {date(r.reversal.createdAt,true)} · {r.reversal.reason}</p>:<MutationForm requestId={randomUUID()} operation="reverse" label="Ödeme kaydını tersle" danger><input type="hidden" name="paymentId" value={r.id}/><label className="block space-y-1.5 text-sm"><span>Tersleme gerekçesi</span><textarea name="reason" className={control} required minLength={5} maxLength={500}/></label><p className={muted}>Yalnız uygun son ödeme terslenebilir. Bu işlem bankadan para iadesi yapmaz.</p></MutationForm>}</div></details>)}</section>
    <div className="flex flex-wrap justify-between gap-2 text-sm"><span>Sayfa {page} / {Math.max(1,Math.ceil(total/limit))}</span><div className="flex gap-2">{page>1&&<Link href={href(page-1)} className="rounded-lg border px-3 py-2">Önceki</Link>}{page*limit<total&&<Link href={href(page+1)} className="rounded-lg border px-3 py-2">Sonraki</Link>}</div></div>
  </ToolShell>;
}
