import type { Metadata } from "next";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { serviceDeskEnabled, serviceCategories, serviceStatus } from "@/lib/saas/service-desk";
import { formatPlatformDate as date, queryPage } from "@/lib/saas/platform-tools";
import ServiceForm from "@/components/saas/service-form";
import { ownerServiceAction as action } from "./actions";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Yardım ve duyurular",robots:{index:false,follow:false}};
const panel="rounded-xl border border-border bg-card p-5";
const control="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";
export default async function SupportPage({searchParams}:{searchParams:Promise<{ticket?:string;page?:string}>}){
  const owner=await requireWorkspaceRole(["OWNER"],"/support");
  if(!serviceDeskEnabled())return <main className="mx-auto max-w-4xl p-6"><h1 className="text-2xl font-semibold">Yardım ve duyurular</h1><p className="mt-3">Uygulama içi destek henüz etkin değil.</p><Link className="underline" href="/subscription">Aboneliğime dön</Link></main>;
  const raw=await searchParams,page=queryPage(raw.page);
  const [count,tickets,selected,announcements]=await Promise.all([
    prisma.saasSupportTicket.count({where:{storeId:owner.storeId}}),
    prisma.saasSupportTicket.findMany({where:{storeId:owner.storeId},skip:(page-1)*25,take:25,orderBy:[{updatedAt:"desc"},{id:"desc"}],select:{id:true,subject:true,status:true,updatedAt:true}}),
    typeof raw.ticket==="string"&&raw.ticket.length<=80?prisma.saasSupportTicket.findFirst({where:{id:raw.ticket,storeId:owner.storeId},include:{messages:{orderBy:[{createdAt:"desc"},{id:"desc"}],take:100,select:{id:true,body:true,adminId:true,createdAt:true}}}}):null,
    prisma.saasAnnouncement.findMany({where:{OR:[{storeId:null},{storeId:owner.storeId}],publishedAt:{not:null,lte:new Date()},archivedAt:null},orderBy:[{publishedAt:"desc"},{id:"desc"}],take:30,select:{id:true,title:true,body:true,publishedAt:true}}),
  ]);
  return <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6"><header><Link className="text-sm underline" href="/subscription">← Aboneliğim</Link><h1 className="mt-2 text-3xl font-semibold">Yardım ve duyurular</h1><p className="text-sm text-muted-foreground">Akıllı Bakkal desteğine ulaşın. Bu sayfayı yalnız işletmenizin sahipleri görebilir.</p></header>
    {!!announcements.length&&<section className={panel}><h2 className="text-lg font-semibold">Duyurular</h2>{announcements.map(a=><article key={a.id} className="mt-3 rounded-lg border p-3"><h3 className="break-words font-semibold">{a.title}</h3><p className="text-xs text-muted-foreground">{date(a.publishedAt,true)}</p><p className="mt-2 whitespace-pre-wrap break-words text-sm">{a.body}</p></article>)}</section>}
    <div className="grid gap-4 lg:grid-cols-2"><section className={panel}><h2 className="text-lg font-semibold">Yeni destek talebi</h2><p className="my-2 text-sm text-muted-foreground">Şifre, kart bilgisi, doğrulama kodu veya müşteri kişisel bilgisi paylaşmayın.</p><ServiceForm action={action} requestId={randomUUID()} op="create" label="Talebi gönder"><label className="block text-sm">Konu<input name="subject" required minLength={5} maxLength={160} className={control}/></label><label className="block text-sm">Kategori<select name="category" className={control}>{Object.entries(serviceCategories).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label className="block text-sm">Açıklama<textarea name="body" rows={4} required minLength={5} maxLength={4000} className={control}/></label></ServiceForm></section>
    <section className={panel}><h2 className="text-lg font-semibold">Taleplerim</h2><p className="text-sm text-muted-foreground">{count} talep · sayfa {page}</p>{tickets.length===0?<p className="mt-3 text-sm">Henüz destek talebi yok.</p>:tickets.map(t=><Link key={t.id} href={`/support?page=${page}&ticket=${encodeURIComponent(t.id)}#conversation`} className="mt-2 block rounded-lg border p-3 hover:bg-muted"><p className="break-words font-medium">{t.subject}</p><p className="text-xs text-muted-foreground">{serviceStatus[t.status]} · {date(t.updatedAt,true)}</p></Link>)}<nav className="mt-4 flex gap-4 text-sm">{page>1&&<Link href={`/support?page=${page-1}`}>← Önceki</Link>}{page*25<count&&page<1000&&<Link href={`/support?page=${page+1}`}>Sonraki →</Link>}</nav></section></div>
    {selected&&<section id="conversation" className={panel}><h2 className="break-words text-lg font-semibold">{selected.subject}</h2><p className="text-sm text-muted-foreground">{serviceStatus[selected.status]} · Son 100 mesaj</p><div className="my-4 max-h-[550px] space-y-3 overflow-auto">{selected.messages.slice().reverse().map(m=><article key={m.id} className="rounded-lg border p-3"><p className="text-xs font-semibold">{m.adminId?"Platform desteği":"İşletme sahibi"} · {date(m.createdAt,true)}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.body}</p></article>)}</div>{selected.status!=="CLOSED"&&<ServiceForm key={selected.id} action={action} requestId={randomUUID()} op="reply" label="Yanıt gönder"><input type="hidden" name="ticketId" value={selected.id}/><textarea name="body" aria-label="Yanıt" required maxLength={4000} rows={4} className={control}/></ServiceForm>}</section>}
  </main>;
}
