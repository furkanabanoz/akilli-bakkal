import Link from "next/link";
import { ArrowLeft, Building2, CircleGauge, Activity, ShieldCheck, Layers3, Wallet, ChartNoAxesCombined, Headset, LogOut, UserRoundPlus } from "lucide-react";
import { logoutPlatformAction } from "@/app/platform/logout/actions";
import type { PlatformAdmin } from "@/lib/saas/admin-auth";

export const panel = "rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900";
export const muted = "text-sm text-slate-600 dark:text-slate-400";
export const control = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950";
export function ToolShell({ admin, title, description, children }: { admin: PlatformAdmin; title: string; description: string; children: React.ReactNode }) {
  const links = [["/platform", "Genel bakış", CircleGauge], ["/platform#tenants", "İşletmeler", Building2], ["/platform/invitations", "İşletme davetleri", UserRoundPlus], ["/platform#plans", "Paketler", Layers3], ["/platform/billing", "Tahsilat merkezi", Wallet], ["/platform/operations", "Operasyon ve güvenlik", Activity], ["/platform/analytics", "Büyüme ve aktivasyon", ChartNoAxesCombined], ["/platform/service", "Destek ve duyurular", Headset], ["/platform/audit", "Denetim merkezi", ShieldCheck]] as const;
  return <div className="min-h-screen bg-slate-50 text-slate-950 dark:bg-slate-950 dark:text-slate-100"><div className="mx-auto grid min-h-screen max-w-[1680px] lg:grid-cols-[230px_minmax(0,1fr)]">
    <aside className="bg-slate-900 p-4 text-slate-100 lg:sticky lg:top-0 lg:h-screen lg:py-7"><Link href="/platform" className="mb-5 flex items-center gap-3 px-2"><span className="grid size-10 place-items-center rounded-xl bg-emerald-600"><ShieldCheck size={23}/></span><span className="font-semibold">Akıllı Bakkal<span className="block text-xs font-normal text-slate-300">Platform yönetimi</span></span></Link><nav aria-label="Platform bölümleri" className="flex flex-wrap gap-1 lg:flex-col">{links.map(([href,label,Icon]) => <Link key={href} href={href} className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm hover:bg-slate-800"><Icon size={17}/>{label}</Link>)}</nav><div className="mt-5 border-t border-slate-700 px-2 pt-4"><p className="break-all text-sm">{admin.identitySubject}</p><form action={logoutPlatformAction}><button className="mt-2 flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-300 hover:bg-slate-800"><LogOut size={16}/> Oturumu kapat</button></form></div></aside>
    <main className="min-w-0 space-y-6 p-4 sm:p-7 lg:p-9"><Link href="/platform" className="inline-flex items-center gap-2 text-sm font-medium text-emerald-800 dark:text-emerald-400"><ArrowLeft size={16}/> Platforma dön</Link><header><h1 className="text-3xl font-semibold tracking-tight">{title}</h1><p className={"mt-2 break-all " + muted}>{description}</p></header>{children}</main>
  </div></div>;
}
export function Metric({ label, value, note }: {label: string; value: React.ReactNode; note?: string}) {
  return <div className={panel}><p className={muted}>{label}</p><p className="mt-2 break-words text-2xl font-semibold tabular-nums">{value}</p>{note && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{note}</p>}</div>;
}
export function Empty({ children }: { children: React.ReactNode }) { return <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-400">{children}</p>; }
