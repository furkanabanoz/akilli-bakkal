export default function LoadingAssistant() {
  return <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6" aria-busy="true">
    <h1 className="text-2xl font-semibold">Akıllı Asistan</h1>
    <p role="status" className="sr-only">İşletme özeti yükleniyor.</p>
    <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
      <div className="h-10 rounded-lg bg-muted" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {["sales", "profit", "stock", "cash"].map(key => <div key={key} className="h-24 rounded-xl bg-muted" />)}
      </div>
      <div className="h-44 rounded-xl bg-muted" />
    </div>
  </main>;
}
