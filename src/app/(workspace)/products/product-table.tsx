"use client";

import Link from "next/link";
import { Barcode, Pencil, Columns3, Download, Tags, CheckCircle2, CircleOff, SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import BulkProductEditor, { type BulkMode } from "./bulk-product-editor";
import { MAX_BULK_PRODUCTS, type BulkProductPreview } from "@/lib/bulk-product-change";
import { useState, useSyncExternalStore } from "react";

type Product = {
  id: string;
  name: string;
  active: boolean;
  categoryId: string | null;
  category: { name: string } | null;
  barcodes: { barcode: string }[];
  salePrice: number;
  purchasePrice: number | null;
  stock: number;
  minStock: number;
};

const columns = {
  barcode: "Barkod",
  category: "Kategori",
  cost: "Alış fiyatı",
  price: "Satış fiyatı",
  stock: "Stok",
};

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

function downloadCsv(rows: Product[], fields: string[]) {
  const values = rows.map(row => ({
    barcode: row.barcodes.map(item => item.barcode).join(", "),
    category: row.category?.name ?? "",
    cost: row.purchasePrice ?? "",
    price: row.salePrice,
    stock: row.stock,
  }));
  function escapeCell(value: string | number) {
    const raw = typeof value === "number"
      ? String(value).replace(".", ",")
      : value.replace(/^(?=\s*[=+@-]|[\t\r\n])/, "'");
    return '"' + raw.replaceAll('"', '""') + '"';
  }
  const keys = fields as (keyof typeof columns)[];
  const lines = [
    ["Ürün", "Durum", ...keys.map(key => columns[key])],
    ...rows.map((row, i) => [
      row.name, row.active ? "Aktif" : "Pasif", ...keys.map(key => values[i][key]),
    ]),
  ];
  const csv = lines.map(line => line.map(escapeCell).join(";")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  link.download = "secili-urunler.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function money(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });
}

function quantity(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    maximumFractionDigits: 3,
  });
}

const action = "inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold hover:border-emerald-500";

export default function ProductTable({ products, canViewCosts, canManage, preferenceKey, categories }: {
  products: Product[];
  canViewCosts: boolean;
  canManage: boolean;
  preferenceKey: string;
  categories: { id: string; name: string }[];
}) {
  const saved = useSyncExternalStore(subscribe, () => {
    try { return localStorage.getItem(preferenceKey) ?? ""; }
    catch { return ""; }
  }, () => "");
  const [override, setOverride] = useState<string>();
  const hidden = new Set((override ?? saved).split(",").filter(Boolean));
  const fields = Object.keys(columns).filter(key => key !== "cost" || canViewCosts);
  const show = (key: string) => fields.includes(key) && !hidden.has(key);
  function save(next: Set<string>) {
    const value = [...next].join(",");
    setOverride(value);
    try { localStorage.setItem(preferenceKey, value); }
    catch { /* Preferences still work for this view. */ }
  }

  const router = useRouter();
  const [selection, setSelection] = useState(new Set<string>());
  const [bulkMode, setBulkMode] = useState<BulkMode | null>(null);
  const [notice, setNotice] = useState("");
  function select(next: Set<string>) { setSelection(next); setBulkMode(null); setNotice(""); }
  function completed(result: BulkProductPreview) {
    setSelection(new Set());
    setBulkMode(null);
    setNotice(`${result.changed.toLocaleString("tr-TR")} ürün başarıyla güncellendi.${result.blocked ? ` ${result.blocked} eksik ürün değişmeden kaldı.` : ""}`);
    router.refresh();
  }
  const selected = products.filter(row => selection.has(row.id));
  const all = products.length > 0 && selected.length === products.length;
  const activeProducts = products.filter(row => row.active);
  const passiveProducts = products.filter(row => !row.active);
  const missingPrice = products.filter(row => row.salePrice <= 0);
  const lowStockProducts = activeProducts.filter(row => row.stock > 0 && row.stock <= row.minStock);
  const active = selected.filter(row => row.active);
  const labels = new URLSearchParams();
  if (active.length <= 100) active.forEach(row => labels.append("ids", row.id));

  return (
    <>
      {notice && <p role="status" className="border-b border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-900">{notice}</p>}
      {products.length > 0 && <>
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 bg-gray-50 px-3 py-2 text-sm">
        <label className="flex cursor-pointer items-center gap-2 py-2 font-semibold">
          <input type="checkbox" className="size-4 accent-emerald-700" data-testid="products-select-all"
            disabled={!!bulkMode} checked={all} ref={node => { if (node) node.indeterminate = !!selected.length && !all; }}
            onChange={() => select(new Set(all ? [] : products.map(row => row.id)))} />
          Tümünü seç ({products.length})
        </label>
        <span role="status" className="text-xs text-gray-600">{selected.length} seçili · filtrelenen liste</span>
        <button className={action} data-testid="products-invert" disabled={!!bulkMode}
          onClick={() => select(new Set(products.filter(row => !selection.has(row.id)).map(row => row.id)))}>
          Seçimi tersine çevir
        </button>
        <button type="button" className={action} disabled={!!bulkMode || !activeProducts.length}
          onClick={() => select(new Set(activeProducts.map(row => row.id)))}>
          Aktifleri seç ({activeProducts.length})
        </button>
        <button type="button" className={action + " disabled:opacity-50"} disabled={!!bulkMode || !passiveProducts.length}
          onClick={() => select(new Set(passiveProducts.map(row => row.id)))}>
          Pasifleri seç ({passiveProducts.length})
        </button>
        <button type="button" className={action} disabled={!!bulkMode || !lowStockProducts.length}
          onClick={() => select(new Set(lowStockProducts.map(row => row.id)))}>
          Azalan stokları seç ({lowStockProducts.length})
        </button>
        {missingPrice.length > 0 && <button type="button" className={action + " disabled:opacity-50"} disabled={!!bulkMode}
          onClick={() => select(new Set(missingPrice.map(row => row.id)))}>
          Eksik fiyatlıları seç ({missingPrice.length})
        </button>}
        {selected.length > 0 && (
          <button className={action} data-testid="products-clear" disabled={!!bulkMode} onClick={() => select(new Set())}>
            Seçimi kaldır
          </button>
        )}
        <details className="ml-auto open:w-full">
          <summary className={action + " cursor-pointer"} data-testid="products-columns">
            <Columns3 size={15} /> Sütunlar
          </summary>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            {fields.map(key => (
              <label key={key} className="flex items-center gap-2 py-2">
                <input type="checkbox" checked={show(key)} data-testid={`products-column-${key}`}
                  className="size-4 accent-emerald-700" onChange={() => {
                    const next = new Set(hidden);
                    if (show(key)) next.add(key);
                    else next.delete(key);
                    save(next);
                  }} />
                {columns[key as keyof typeof columns]}
              </label>
            ))}
            <button className={action} onClick={() => save(new Set())}>Varsayılan sütunlar</button>
          </div>
        </details>
      </div>
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-emerald-200 bg-emerald-50 p-3">
          {canManage && <>
            <strong className="w-full text-sm text-emerald-900">{selected.length.toLocaleString("tr-TR")} seçili ürünle işlem yap</strong>
            <button type="button" disabled={!!bulkMode || selected.length > MAX_BULK_PRODUCTS || !selected.some(row => !row.active)} onClick={() => setBulkMode("active")}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40" data-testid="products-activate"><CheckCircle2 size={16}/> Aktif yap ({selected.length - active.length})</button>
            <button type="button" disabled={!!bulkMode || selected.length > MAX_BULK_PRODUCTS || !active.length} onClick={() => setBulkMode("passive")}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold disabled:opacity-40" data-testid="products-deactivate"><CircleOff size={16}/> Pasif yap ({active.length})</button>
            <button type="button" disabled={!!bulkMode || selected.length > MAX_BULK_PRODUCTS} onClick={() => setBulkMode("edit")}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold disabled:opacity-40" data-testid="products-bulk-edit"><SlidersHorizontal size={16}/> Toplu düzenle</button>
            {selected.length > MAX_BULK_PRODUCTS && <p className="w-full text-xs text-red-800">Bir işlemde en fazla 20.000 ürün düzenlenebilir. Kategori veya arama ile seçimi daraltın.</p>}
          </>}
          <button className={action} data-testid="products-csv" onClick={() => downloadCsv(selected, fields.filter(show))}>
            <Download size={15} /> CSV indir ({selected.length})
          </button>
          {canManage && (
            <>
              {active.length > 0 && active.length <= 100 ? (
                <Link prefetch={false} className={action} data-testid="products-labels" href={`/products/labels?${labels}`}>
                  <Tags size={15} /> Raf etiketi ({active.length})
                </Link>
              ) : <span className="text-xs">Etiket için 1–100 aktif ürün seçin.</span>}
              {active.length > 0 && active.length <= 100 ? <Link prefetch={false} className={action} data-testid="products-pricing" href={`/products/pricing?${labels}`}>
                Seçili ürünleri fiyatlandır ({active.length})
              </Link> : <span className="text-xs">Seçili fiyatlandırma için 1–100 aktif ürün seçin; daha büyük işlemler için toplu fiyat yönetimini kullanın.</span>}
            </>
          )}
          <p className="w-full text-xs text-gray-600">
            CSV yalnızca görünür veri sütunlarını içerir.
            {canManage && " Etiket ve seçili fiyat işlemleri yalnızca seçtiğiniz aktif ürünleri kapsar."}
          </p>
        </div>
      )}
      {canManage && bulkMode && selected.length > 0 && <BulkProductEditor key={bulkMode} mode={bulkMode}
        ids={selected.filter(row => bulkMode === "edit" || (bulkMode === "active" ? !row.active : row.active)).map(row => row.id)} categories={categories} onClose={() => setBulkMode(null)} onDone={completed}/>}
      <div className="overflow-x-auto" role="region" aria-label="Ürün sonuçları" tabIndex={0}>

        <table className="w-full text-left text-sm max-lg:block lg:min-w-[860px]">

          <caption className="sr-only">Ürün fiyatları ve stok bilgileri</caption>
          <thead className="max-lg:sr-only border-b border-gray-100 bg-gray-50 text-xs uppercase tracking-wide text-gray-600">

            <tr>
              <th scope="col" className="px-3 py-2">
                Ürün
              </th>

              {show("barcode") && (<th scope="col" className="px-3 py-2">
                Barkod
              </th>)}

              {show("category") && (<th scope="col" className="px-3 py-2">
                Kategori
              </th>)}

              {show("cost") && (
                <th scope="col" className="px-3 py-2 text-right">
                  Alış fiyatı
                </th>
              )}

              {show("price") && (<th scope="col" className="px-3 py-2 text-right">
                Satış fiyatı
              </th>)}

              {show("stock") && (<th scope="col" className="px-3 py-2 text-right">
                Stok
              </th>)}

              <th scope="col" className="px-3 py-2 text-right">
                İşlemler
              </th>
            </tr>

          </thead>

          <tbody className="max-lg:block divide-y divide-gray-100">

            {products.map((product) => {

              const stock = product.stock;

              const minimum = Number(
                product.minStock,
              );

              const isEmpty = stock <= 0;

              const isLow =
                !isEmpty &&
                minimum > 0 &&
                stock <= minimum;

              return (
                <tr
                  key={product.id}
                  data-selected={selection.has(product.id) ? "" : undefined}
                  className="data-selected:bg-emerald-50 transition hover:bg-gray-50 focus-within:bg-emerald-50 max-lg:grid max-lg:grid-cols-2 max-lg:gap-2 max-lg:p-3 max-lg:[&>td]:min-w-0 max-lg:[&>td]:p-0"
                >

                  {/* ÜRÜN ADI */}

                  <td className="px-3 py-2 max-lg:col-span-2">

                    <input type="checkbox" className="mr-2 size-4 align-middle accent-emerald-700"
                      data-testid="products-row-select" aria-label={`${product.name} seç`}
                      disabled={!!bulkMode} checked={selection.has(product.id)} onChange={() => {
                        const next = new Set(selection);
                        if (next.has(product.id)) next.delete(product.id);
                        else next.add(product.id);
                        select(next);
                      }} />
                    {canManage ? <Link
                      href={`/products/${product.id}`}
                      className="[overflow-wrap:anywhere] font-semibold text-gray-900 hover:text-emerald-700 hover:underline"
                    >
                      {product.name}
                    </Link> : <span className="[overflow-wrap:anywhere] font-semibold text-gray-900">{product.name}</span>}

                    <div className="mt-1 flex items-center gap-2">

                      <span
                        className={`inline-flex rounded-md px-2 py-1 text-xs font-semibold ${
                          product.active
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {product.active
                          ? "Aktif"
                          : "Pasif"}
                      </span>

                      {product.salePrice <= 0 && <span className="text-xs font-medium text-amber-800">Satış fiyatı eksik</span>}

                      {isEmpty && (
                        <span className="text-xs font-medium text-red-600">
                          Stok tükendi
                        </span>
                      )}

                      {isLow && (
                        <span className="text-xs font-medium text-orange-600">
                          Azalan stok
                        </span>
                      )}

                    </div>

                  </td>

                  {/* BARKOD */}

                  {show("barcode") && (<td className="px-3 py-2">
                    <span aria-hidden="true" className="block text-xs text-gray-600 lg:hidden">Barkod</span>

                    <div className="flex items-center gap-2 text-gray-600">

                      <Barcode
                        size={16}
                        className="shrink-0"
                      />

                      <span className="break-all lg:max-w-44 font-mono text-xs">
                        {product.barcodes.length > 0
                          ? product.barcodes
                              .map((item) => item.barcode)
                              .join(", ")
                          : "Barkod tanımlanmamış"}
                      </span>

                    </div>

                  </td>)}

                  {/* KATEGORİ */}

                  {show("category") && (<td className="px-3 py-2">
                    <span aria-hidden="true" className="block text-xs text-gray-600 lg:hidden">Kategori</span>

                    <span className="[overflow-wrap:anywhere] rounded-lg bg-gray-100 px-2.5 py-1.5 text-xs font-medium text-gray-700">
                      {product.category?.name ?? "Kategorisiz"}
                    </span>

                  </td>)}

                  {/* ALIŞ FİYATI */}

                  {show("cost") && (
                    <td className="px-3 py-2 text-right tabular-nums text-gray-600">
                    <span aria-hidden="true" className="block text-xs text-gray-600 lg:hidden">Alış fiyatı</span>
                      {money(product.purchasePrice)}
                    </td>
                  )}

                  {/* SATIŞ FİYATI */}

                  {show("price") && (<td className="px-3 py-2 text-right font-semibold tabular-nums text-gray-900">
                    <span aria-hidden="true" className="block text-xs text-gray-600 lg:hidden">Satış fiyatı</span>
                    {money(product.salePrice)}
                  </td>)}

                  {/* STOK */}

                  {show("stock") && (<td className="px-3 py-2 text-right">
                    <span aria-hidden="true" className="block text-xs text-gray-600 lg:hidden">Stok</span>

                    <div className="flex flex-col items-end gap-1">

                      <span
                        className={`inline-flex rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                          isEmpty
                            ? "bg-red-100 text-red-700"
                            : isLow
                              ? "bg-orange-100 text-orange-700"
                              : "bg-emerald-100 text-emerald-700"
                        }`}
                      >
                        {quantity(stock)}
                      </span>

                      <span className="text-xs text-gray-600">
                        Minimum: {quantity(minimum)}
                      </span>

                    </div>

                  </td>)}

                  {/* İŞLEMLER */}

                  <td className="px-3 py-2 text-right max-lg:col-span-2">

                    <div className="flex flex-wrap justify-end gap-2">

                      {canManage && <><Link
                        href={`/products/${product.id}`}
                        className="inline-flex items-center rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800"
                      >
                        Profil
                      </Link>

                      <Link
                        href={`/products/${product.id}/stock`}
                        className="inline-flex items-center rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                      >
                        Stok
                      </Link></>}

                      {canManage && (
                        <Link
                          href={`/products/${product.id}/edit`}
                          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                        >
                          <Pencil size={14} />
                          Düzenle
                        </Link>
                      )}

                    </div>

                  </td>

                </tr>
              );
            })}

          </tbody>

        </table>

      </div>
      </>}
    </>
  );
}
