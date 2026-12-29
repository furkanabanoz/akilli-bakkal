import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ShieldCheck, LockKeyhole } from "lucide-react";
import { getPlatformAdmin, isPlatformAdminEnabled } from "@/lib/saas/admin-auth";
import { loginPlatformAction } from "./actions";
import { PlatformLoginSubmit } from "./submit-button";

export const metadata: Metadata = {
  title: "Platform yönetimi giriş",
  robots: { index: false, follow: false, nocache: true },
};
export const dynamic = "force-dynamic";

export default async function PlatformLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getPlatformAdmin()) redirect("/platform");
  const enabled = isPlatformAdminEnabled();
  const failed = (await searchParams).error === "1";
  return (
    <main className="min-h-screen bg-slate-950 text-white flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-[440px]">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded-sm">
          <span className="flex size-8 items-center justify-center rounded-lg border border-emerald-400/30 bg-emerald-400/10"><ShieldCheck size={18} className="text-emerald-300" /></span>
          Akıllı Bakkal
        </Link>
        <div className="mt-8 rounded-3xl border border-slate-700 bg-slate-900 p-6 sm:p-9 shadow-2xl">
          <div className="mb-6 flex size-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-300"><LockKeyhole className="size-5" aria-hidden /></div>
          <h1 className="text-2xl font-semibold tracking-tight">Platform yönetimine giriş</h1>
          <p className="mt-2 text-sm leading-6 text-slate-300">Bu alan yalnızca yetkili platform yöneticileri içindir. İşletme hesabınızla giriş yapamazsınız.</p>
          {!enabled ? (
            <div role="status" className="mt-7 rounded-xl border border-slate-600 bg-slate-800 p-4 text-sm text-slate-200">Platform yönetimi şu anda etkin değil.</div>
          ) : (
            <form action={loginPlatformAction} className="mt-7 grid gap-5">
              {failed && <p role="alert" className="rounded-xl bg-red-950 p-3 text-sm text-red-200 border border-red-800">Giriş doğrulanamadı. Bilgilerinizi ve tek kullanımlık kodunuzu kontrol edin veya daha sonra yeniden deneyin.</p>}
              <label className="grid gap-2 text-sm font-medium" htmlFor="platform-subject">Yönetici kimliği
                <input id="platform-subject" name="subject" autoComplete="username" maxLength={120} required className="min-h-12 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400" />
              </label>
              <label className="grid gap-2 text-sm font-medium" htmlFor="platform-password">Parola
                <input id="platform-password" name="password" type="password" autoComplete="current-password" maxLength={512} required className="min-h-12 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400" />
              </label>
              <label className="grid gap-2 text-sm font-medium" htmlFor="platform-code">Doğrulama kodu
                <input id="platform-code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required aria-describedby="platform-code-help" className="min-h-12 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 text-white tracking-widest tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400" />
                <span id="platform-code-help" className="font-normal text-slate-400">Doğrulama uygulamanızdaki altı haneli kod.</span>
              </label>
              <PlatformLoginSubmit />
            </form>
          )}
        </div>
        <p className="mx-3 mt-5 text-center text-xs text-slate-400">Platform oturumu ile işletme oturumu birbirinden bağımsızdır.</p>
        <Link href="/login" className="mt-4 block text-center text-sm text-slate-300 underline underline-offset-4 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400">İşletme hesabına giriş</Link>
      </div>
    </main>
  );
}
