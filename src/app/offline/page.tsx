"use client";

import { WifiOff, RefreshCw } from "lucide-react";
import Image from "next/image";

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <section className="w-full max-w-md rounded-3xl border bg-card p-8 text-center shadow-sm">
        <Image
          src="/icons/icon-192.png"
          width={80}
          height={80}
          unoptimized
          alt="Akıllı Bakkal"
          className="mx-auto mb-6 h-20 w-20 rounded-2xl"
        />

        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-amber-500/10 text-amber-600">
          <WifiOff size={32} />
        </div>

        <h1 className="text-2xl font-bold">
          Bağlantı kesildi
        </h1>

        <p className="mt-3 text-sm text-muted-foreground">
          Akıllı Bakkal şu anda sunucuya ulaşamıyor.
          İnternet bağlantınızı kontrol edin.
        </p>

        <button
          type="button"
          onClick={() => window.location.replace("/")}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 font-semibold text-white hover:bg-emerald-800"
        >
          <RefreshCw size={18} />
          Tekrar bağlan
        </button>

        <p className="mt-6 text-xs text-muted-foreground">
          Akıllı Bakkal · Offline altyapısı
        </p>
      </section>
    </main>
  );
}
