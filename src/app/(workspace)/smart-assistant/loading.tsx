export default function LoadingAssistant() {
  return <main data-ui-page="admin" className="mx-auto max-w-[1700px] space-y-5 bg-background px-3 py-5 text-foreground sm:px-6" aria-busy="true">
    <h1 className="text-2xl font-semibold">Akıllı Asistan</h1>
    <p role="status" className="sr-only">İşletme özeti yükleniyor.</p>
    <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
      <div className="h-14 rounded-xl border bg-card" />
      <div className="space-y-4 rounded-2xl border bg-card p-5 sm:p-7">
        <div className="h-8 w-2/3 max-w-xs rounded bg-muted" />
        <div className="h-4 w-4/5 max-w-lg rounded bg-muted" />
        <div className="h-11 w-36 rounded-xl bg-muted" />
        <div className="grid gap-3 border-t pt-4 sm:grid-cols-3">
          {["sales", "profit", "stock"].map(key => <div key={key} className="h-16 rounded-xl bg-muted" />)}
        </div>
      </div>
      <div className="h-44 rounded-2xl border bg-card" />
    </div>
  </main>;
}
