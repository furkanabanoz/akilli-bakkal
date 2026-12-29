"use client";

export default function SubscriptionError({ reset }: { error: Error & { digest?: string }, reset: () => void }) {
  return <main className="mx-auto max-w-6xl p-4 sm:p-6"><section className="rounded-2xl border border-border bg-card p-6"><h1 className="text-xl font-semibold">Abonelik bilgileri yüklenemedi</h1><p className="mt-2 text-sm text-muted-foreground">Kayıtlarınız hakkında şu anda kesin bilgi verilemiyor. Lütfen tekrar deneyin.</p><button className="mt-4 min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground" onClick={reset}>Tekrar dene</button></section></main>;
}
