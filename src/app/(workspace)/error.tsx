"use client";

import Link from "next/link";

export default function WorkspaceError({ retry }: { retry: () => void }) {
  return (
    <section role="alert" className="mx-auto my-8 max-w-lg space-y-3 rounded-xl border bg-card p-5 text-sm">
      <h1 className="text-lg font-semibold">Sayfa görüntülenemedi</h1>
      <p>Bağlantınızı kontrol edin. Bir ödeme veya satış gönderdiyseniz aynı işlemi tekrarlamadan önce kaydını kontrol edin.</p>
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" onClick={retry} className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white">Yeniden dene</button>
        <Link href="/" className="underline">Ana sayfaya dön</Link>
      </div>
    </section>
  );
}
