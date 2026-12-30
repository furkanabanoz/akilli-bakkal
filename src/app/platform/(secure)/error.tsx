"use client";
import Link from "next/link";
export default function PlatformError({reset}:{reset:()=>void}) {
  return <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 p-6"><h1 className="text-2xl font-semibold">Platform ekranı yüklenemedi</h1><p className="text-sm text-slate-500">Bağlantı veya oturum sorunu olabilir. Ayrıntılar güvenlik nedeniyle gösterilmiyor.</p><div className="flex flex-wrap gap-2"><button onClick={reset} className="rounded-xl bg-emerald-800 px-4 py-2 text-sm font-semibold text-white">Tekrar dene</button><Link href="/platform/login" className="rounded-xl border px-4 py-2 text-sm font-semibold">Giriş ekranı</Link></div></main>;
}
