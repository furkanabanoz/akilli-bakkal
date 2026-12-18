export default function Loading() {
  return (
    <div role="status" className="space-y-4 p-4 text-sm text-muted-foreground">
      İçerik yükleniyor…
      <div aria-hidden className="grid gap-3 sm:grid-cols-3 motion-safe:animate-pulse">
        {[1,2,3].map(key => <div key={key} className="h-20 rounded-xl border bg-card" />)}
        <div className="h-56 rounded-xl border bg-card sm:col-span-3" />
      </div>
    </div>
  );
}
