export default function LoadingSubscription() {
  return <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6" aria-busy="true"><h1 className="text-2xl font-semibold">Aboneliğim</h1><p role="status" className="text-sm text-muted-foreground">Abonelik ve ödeme kayıtları yükleniyor...</p><div className="h-48 animate-pulse rounded-2xl border border-border bg-muted" aria-hidden="true" /></main>;
}
