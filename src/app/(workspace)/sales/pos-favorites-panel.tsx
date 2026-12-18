"use client";
import { useEffect, useState } from "react";
import { getOfflineDb } from "@/lib/offline/db";
import { savePosFavorites } from "./pos-tools-actions";

type QuickProduct = { id: string; name: string; price: number; stock: number };
export default function PosFavoritesPanel({ storeId, products, initialIds, available, canManage, offline, onSelect, onSaved }: {
  storeId: string; products: QuickProduct[]; initialIds: string[]; available: boolean;
  canManage: boolean; offline: boolean; onSelect: (product: QuickProduct) => void;
  onSaved?: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState(false);
  const [ids, setIds] = useState<string[]>(initialIds);
  const [candidate, setCandidate] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      const db = getOfflineDb();
      if (!offline && available) {
        await db.posFavorites.put({ storeId, productIds: initialIds });
        return initialIds;
      }
      return (await db.posFavorites.get(storeId))?.productIds ?? initialIds;
    }).then((saved) => { if (active) setIds(saved); }).catch(() => {
      if (active) setMessage("Favorilerin yerel kaydı okunamadı.");
    });
    return () => { active = false; };
  }, [storeId, initialIds, offline, available]);
  async function save() {
    setSaving(true); setMessage("");
    try {
      const result = await savePosFavorites(ids);
      if (!result.success) { setMessage(result.error ?? "Favoriler kaydedilemedi."); return; }
      await getOfflineDb().posFavorites.put({ storeId, productIds: ids });
      onSaved?.(ids);
      setEditing(false); setMessage("Favoriler kaydedildi.");
    } catch { setMessage("Favoriler kaydedilemedi. Yeniden deneyin."); }
    finally { setSaving(false); }
  }
  return <section aria-label="Favori ürünler" className="mb-3 rounded-xl border border-gray-200 p-2 dark:border-gray-700">
    <div className="flex items-center justify-between gap-2 text-xs">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-11 font-semibold">★ Hızlı ürünler {open ? "▴" : "▾"}</button>
      {canManage && <button type="button" disabled={offline || saving} onClick={() => { setOpen(true); setEditing(!editing); }} className="min-h-11 text-emerald-700">Favorileri düzenle</button>}
    </div>
    {open && <div className="flex gap-2 overflow-x-auto pb-1">
      {ids.map((id, index) => {
        const product = products.find((item) => item.id === id);
        if (!product) return null;
        return <div key={id} className="shrink-0 rounded-lg border border-gray-200 dark:border-gray-700">
          <button type="button" disabled={product.stock <= 0 || saving} onClick={() => onSelect(product)} className="min-h-14 min-w-28 touch-manipulation rounded-lg p-2 text-left hover:bg-emerald-50 dark:hover:bg-emerald-950 text-xs disabled:opacity-40">
            <span className="block max-w-40 truncate font-semibold">{product.name}</span>
            <span>{product.price.toLocaleString("tr-TR", { style: "currency", currency: "TRY" })} · Stok: {product.stock}</span>
          </button>
          {editing && <div className="flex justify-around border-t text-base [&>button]:size-11 [&>button:disabled]:opacity-40">
            <button type="button" aria-label={`${product.name} favorisini sola taşı`} disabled={!index || saving} onClick={() => setIds((old) => { const next = [...old]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })}>←</button>
            <button type="button" aria-label={`${product.name} favorisini sağa taşı`} disabled={index === ids.length - 1 || saving} onClick={() => setIds((old) => { const next = [...old]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; return next; })}>→</button>
            <button type="button" aria-label={`${product.name} favorisini kaldır`} disabled={saving} onClick={() => setIds(ids.filter((item) => item !== id))}>×</button>
          </div>}
        </div>;
      })}
      {!ids.length && <span className="py-2 text-xs text-gray-500">Henüz favori ürün seçilmedi.</span>}
    </div>}
    {editing && <div className="mt-2 flex flex-wrap gap-2 text-xs">
      <select aria-label="Favori ürün seç" value={candidate} disabled={saving} onChange={(event) => setCandidate(event.target.value)} className="min-h-11 min-w-0 max-w-full flex-auto rounded border bg-transparent p-2">
        <option value="">Ürün seçin</option>{products.filter((p) => !ids.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <button type="button" className="min-h-11 rounded border px-3 disabled:opacity-40" disabled={!candidate || saving || ids.length >= 100} onClick={() => { setIds([...ids, candidate]); setCandidate(""); }}>Ekle</button>
      <button type="button" disabled={offline || saving || !available} onClick={() => void save()} className="min-h-11 rounded bg-emerald-700 px-3 text-white">Kaydet</button>
      {!available && <span role="status">Mağaza favorileri için hazırlanan migration henüz uygulanmamış.</span>}
    </div>}
    {message && <p role="status" className="mt-1 text-xs">{message}</p>}
  </section>;
}
