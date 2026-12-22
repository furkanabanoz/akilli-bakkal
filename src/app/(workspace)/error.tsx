"use client";

import Link from "next/link";

export default function WorkspaceError({ retry }: { retry: () => void }) {
  return (
    <section aria-labelledby="workspace-error-title" className="mx-auto my-8 max-w-lg space-y-4 rounded-2xl border border-border bg-card p-5 text-sm sm:p-7">
      <div role="alert" className="space-y-2">
        <h1 id="workspace-error-title" className="text-2xl font-semibold tracking-tight">Sayfa görüntülenemedi</h1>
        <p className="leading-6 text-muted-foreground">Bağlantınızı kontrol edin. Bir ödeme veya satış gönderdiyseniz aynı işlemi tekrarlamadan önce kaydını kontrol edin.</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" onClick={retry} className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-primary-foreground">Yeniden dene</button>
        <Link href="/" className="inline-flex min-h-11 items-center underline underline-offset-4">Ana sayfaya dön</Link>
      </div>
    </section>
  );
}
