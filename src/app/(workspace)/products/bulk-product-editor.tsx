"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, X } from "lucide-react";
import { applyBulkProductChange, previewBulkProductChange } from "./bulk-actions";
import type { BulkProductChange, BulkProductPreview } from "@/lib/bulk-product-change";

export type BulkMode = "active" | "passive" | "edit";
const fieldClass = "mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";
const buttonClass = "min-h-11 rounded-lg border border-border px-4 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-50";

export default function BulkProductEditor({ mode, ids, categories, onClose, onDone }: {
  mode: BulkMode;
  ids: string[];
  categories: { id: string; name: string }[];
  onClose: () => void;
  onDone: (result: BulkProductPreview) => void;
}) {
  const [status, setStatus] = useState<BulkProductChange["status"]>(mode === "edit" ? "keep" : mode);
  const [category, setCategory] = useState("");
  const [salePrice, setSalePrice] = useState("");
  const [purchasePrice, setPurchasePrice] = useState("");
  const [vatRate, setVatRate] = useState("");
  const [minStock, setMinStock] = useState("");
  const [review, setReview] = useState<{ input: BulkProductChange; preview: BulkProductPreview } | null>(null);
  const [confirmVat, setConfirmVat] = useState(false);
  const [allowPartial, setAllowPartial] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function resetReview() {
    setReview(null); setConfirmVat(false); setAllowPartial(false); setError("");
  }
  function input(): BulkProductChange {
    return { ids, status,
      ...(category ? { categoryId: category === "__uncategorized" ? null : category } : {}),
      ...(salePrice.trim() ? { salePrice: salePrice.trim() } : {}),
      ...(purchasePrice.trim() ? { purchasePrice: purchasePrice.trim() } : {}),
      ...(vatRate.trim() ? { vatRate: vatRate.trim() } : {}),
      ...(minStock.trim() ? { minStock: minStock.trim() } : {}) };
  }
  function preview() {
    resetReview();
    const request = input();
    startTransition(async () => {
      try {
        const result = await previewBulkProductChange(request);
        if (!result.ok) setError(result.message);
        else setReview({ input: request, preview: result.preview });
      } catch { setError("Önizleme alınamadı. Bağlantınızı ve yetkinizi kontrol edin."); }
    });
  }
  function apply() {
    if (!review) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await applyBulkProductChange(review.input, review.preview.fingerprint, confirmVat, allowPartial);
        if (!result.ok) { setError(result.message); setReview(null); }
        else onDone(result.preview);
      } catch { setError("İşlem sonucu doğrulanamadı. Listeyi yenileyip ürün durumlarını kontrol edin."); setReview(null); }
    });
  }
  const p = review?.preview;
  const vatRequired = !!(p?.activating || p?.vatChanging);

  return <section aria-label="Seçili ürünleri toplu düzenle" className="border-b border-border bg-card p-3 sm:p-4">
    <div className="mb-3 flex items-center justify-between gap-3">
      <div>
        <h3 className="font-semibold text-foreground">{mode === "active" ? "Ürünleri satışa aç" : mode === "passive" ? "Ürünleri satışa kapat" : "Toplu ürün düzenleme"}</h3>
        <p className="text-sm text-muted-foreground">{ids.length.toLocaleString("tr-TR")} seçili ürün</p>
      </div>
      <button type="button" disabled={pending} onClick={onClose} className="min-h-11 min-w-11 rounded-lg hover:bg-muted" aria-label="Toplu düzenlemeyi kapat"><X className="mx-auto" size={20}/></button>
    </div>
    {mode === "passive" && <p className="mb-3 text-sm text-muted-foreground">Ürünler yeni satışlara kapatılır. Stok ve geçmiş satışlar silinmez. Çevrimdışı kasaların kataloglarını bağlantı kurunca yenileyin.</p>}
    {mode === "active" && <p className="mb-3 text-sm text-muted-foreground">Geçerli satış fiyatı olan ürünleri açabilirsiniz. Eksik ürünler listelenecek; KDV oranlarını kaydetmeden önce onaylayın.</p>}

    <fieldset disabled={pending} className="min-w-0 space-y-3">
      {mode === "edit" && <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">Satış durumu
          <select value={status} onChange={e => { setStatus(e.target.value as typeof status); resetReview(); }} className={fieldClass}>
            <option value="keep">Değiştirme</option><option value="active">Aktif yap</option><option value="passive">Pasif yap</option>
          </select>
        </label>
        <label className="text-sm font-medium">Kategori
          <select value={category} onChange={e => { setCategory(e.target.value); resetReview(); }} className={fieldClass}>
            <option value="">Değiştirme</option><option value="__uncategorized">Kategorisiz yap</option>
            {categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      </div>}

      {mode !== "passive" && <details open={mode === "edit" ? true : undefined} className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer text-sm font-semibold">{mode === "active" ? "Eksik fiyat veya KDV bilgilerini tamamla" : "Fiyat, KDV ve stok uyarı seviyesi"}</summary>
        <p className="mt-2 text-xs text-muted-foreground">Yalnızca doldurduğunuz alanlar tüm seçili ürünlere aynı değerle uygulanır. Boş alanlar değişmez. Gerçek stok miktarı değişmez.</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {([
            ["Satış fiyatı (₺)", salePrice, setSalePrice],
            ["Alış fiyatı (₺)", purchasePrice, setPurchasePrice],
            ["KDV (%)", vatRate, setVatRate],
            ["Minimum stok", minStock, setMinStock],
          ] as const).map(([label, value, set]) => <label key={label} className="text-sm font-medium">{label}
            <input inputMode="decimal" maxLength={20} value={value} onChange={e => { set(e.target.value); resetReview(); }} placeholder="Değiştirme" className={fieldClass}/>
          </label>)}
        </div>
      </details>}

      {!p && <button type="button" onClick={preview} className="min-h-11 rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{pending ? "Kontrol ediliyor…" : "Değişiklikleri kontrol et"}</button>}
      {p && <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3" aria-label="Toplu işlem önizlemesi">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <strong>{p.changed.toLocaleString("tr-TR")} ürün değişecek</strong>
          <span>{p.unchanged} değişmeyecek</span>
          {!!p.activating && <span className="font-medium text-emerald-700">{p.activating} satışa açılacak</span>}
          {!!p.deactivating && <span>{p.deactivating} satışa kapanacak</span>}
        </div>
        {!!p.blocked && <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">{p.blocked} ürün satışa açılamıyor.</p>
          <ul className="mt-1 list-inside list-disc">
            {p.blockedExamples.map((item, i) => <li key={i}>{item.name}: {item.reason}</li>)}
            {p.blocked > p.blockedExamples.length && <li>Ve {p.blocked - p.blockedExamples.length} ürün daha</li>}
          </ul>
          {!!p.changed && <label className="mt-3 flex items-start gap-2"><input type="checkbox" checked={allowPartial} onChange={e => setAllowPartial(e.target.checked)} className="mt-1 size-4"/> Eksik ürünler değişmeden kalsın, yalnızca hazır ürünlere uygula.</label>}
        </div>}
        {vatRequired && <label className="flex items-start gap-2 rounded-lg border border-border bg-background p-3 text-sm">
          <input type="checkbox" checked={confirmVat} onChange={e => setConfirmVat(e.target.checked)} className="mt-1 size-4 shrink-0"/>
          <span>KDV oranlarının doğru olduğunu onaylıyorum.<span className="mt-1 block text-xs text-muted-foreground">{p.vatRates.map(v => `%${Number(v.rate).toLocaleString("tr-TR")} (${v.count} ürün)`).join(" · ")}</span></span>
        </label>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!p.changed || (vatRequired && !confirmVat) || (!!p.blocked && !allowPartial) || pending} onClick={apply}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40">
            <CheckCircle2 size={16}/>{pending ? "Kaydediliyor…" : `${p.changed.toLocaleString("tr-TR")} ürüne uygula`}
          </button>
          <button type="button" className={buttonClass} onClick={resetReview}>Önizlemeyi değiştir</button>
        </div>
      </div>}
    </fieldset>
    {error && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  </section>;
}
