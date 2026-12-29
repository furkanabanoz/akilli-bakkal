"use client";

import { useState } from "react";

type LabelProduct = { id: string; name: string; price: string; category: string | null; barcode?: string };

export default function LabelSelection({ products, width, height, thermal }: {
  products: LabelProduct[];
  width: number;
  height: number;
  thermal: boolean;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const all = products.length > 0 && selected.size === products.length;
  return <form aria-label="Etiketleri hazırla" className="grid gap-4 rounded-xl border border-border bg-card p-4">
    <fieldset className="grid min-w-0 gap-3 border-b border-border pb-4 sm:grid-cols-4">
      <legend className="mb-2 font-semibold">Baskı şablonu</legend>
      <label>Şablon <select name="format" defaultValue={thermal ? "thermal" : "a4"} className="block min-h-10 w-full rounded-md border bg-background px-2"><option value="a4">A4</option><option value="thermal">Termal</option></select></label>
      <label>Termal genişlik (mm) <input name="width" type="number" min="40" max="100" defaultValue={width} className="block min-h-10 w-full rounded-md border bg-background px-2" /></label>
      <label>Termal yükseklik (mm) <input name="height" type="number" min="30" max="100" defaultValue={height} className="block min-h-10 w-full rounded-md border bg-background px-2" /></label>
      <label>Ürün başına adet <input name="copies" type="number" min="1" max="5" defaultValue={1} required className="block min-h-10 w-full rounded-md border bg-background px-2" /></label>
    </fieldset>
    <fieldset>
      <legend className="mb-2 font-medium">Etiket basılacak ürünler</legend>
      <label className="flex min-h-11 items-center gap-2 rounded-md border-b p-2 font-medium">
        <input type="checkbox" checked={all} ref={node => { if (node) node.indeterminate = selected.size > 0 && !all; }}
          onChange={() => setSelected(new Set(all ? [] : products.map(product => product.id)))} />
        Bu sayfadaki tüm ürünleri seç ({products.length})
      </label>
      <div className="grid gap-1 sm:grid-cols-2">
        {products.map(product => <label key={product.id} className="flex min-h-12 min-w-0 items-center gap-2 rounded-md p-2 hover:bg-muted">
          <input type="checkbox" checked={selected.has(product.id)} name="ids" value={product.id}
            aria-label={product.name} aria-describedby={`label-description-${product.id} label-price-${product.id}`} onChange={event => {
            const checked = event.target.checked;
            setSelected(previous => {
              const next = new Set(previous);
              if (checked) next.add(product.id); else next.delete(product.id);
              return next;
            });
          }} />
          <span className="min-w-0 flex-1 break-words"><span className="block font-medium">{product.name}</span><span id={`label-description-${product.id}`} className="block text-xs text-muted-foreground">{product.barcode ?? "Barkodsuz"} · {product.category ?? "Kategorisiz"}</span></span>
          <span id={`label-price-${product.id}`} className="shrink-0 text-sm tabular-nums">{product.price}</span>
        </label>)}
      </div>
    </fieldset>
    <div className="flex flex-wrap items-center gap-3">
      <button disabled={!selected.size} className="min-h-11 rounded-md bg-primary px-4 font-medium text-primary-foreground disabled:opacity-50">Seçilen etiketleri hazırla</button>
      <span role="status" className="text-sm text-muted-foreground">{selected.size} ürün seçildi</span>
      <p className="w-full text-xs text-muted-foreground">Seçimler bu sayfa içindir. Başka sayfaya geçmeden önce etiketlerinizi hazırlayın.</p>
    </div>
  </form>;
}
