"use client";

import Link from "next/link";

export default function AssistantError({ retry }: { retry: () => void }) {
  return <main data-ui-page="admin" className="mx-auto max-w-6xl space-y-3 bg-background p-4 text-foreground">
    <h1 className="text-xl font-semibold">Akıllı Asistan</h1>
    <p role="alert">Analiz verileri şu anda alınamadı. Bu ekrandaki hata satış işlemlerini durdurmaz.</p>
    <div className="flex flex-wrap gap-3">
      <button className="rounded border px-3 py-2" onClick={retry}>Tekrar dene</button>
      <Link className="rounded border px-3 py-2" href="/sales">Satış noktasına git</Link>
    </div>
  </main>;
}
