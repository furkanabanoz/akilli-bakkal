export default function Loading() {
  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
      <p role="status" className="text-sm text-muted-foreground">İçerik yükleniyor…</p>
      <div aria-hidden="true" className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between gap-4 border-b border-border p-4 motion-safe:animate-pulse">
          <div className="h-5 w-36 max-w-1/2 rounded bg-muted" />
          <div className="h-9 w-20 rounded-lg bg-muted" />
        </div>
        <div className="divide-y divide-border">
          {[1, 2, 3, 4].map(key => (
            <div key={key} className="flex justify-between gap-4 p-4 motion-safe:animate-pulse">
              <div className="h-3 w-1/3 rounded bg-muted" />
              <div className="h-3 w-1/6 rounded bg-muted" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
