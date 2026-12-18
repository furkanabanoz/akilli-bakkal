"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, Barcode } from "lucide-react";
import { internalBarcode } from "@/lib/label-barcode";

type Match = {
  id: string;
  name: string;
  unit: string;
  active: boolean;
  category: string | null;
  stock: string;
  barcodes: string[];
};

const unitShort: Record<string, string> = {
  PIECE: "adet",
  KG: "kg",
  GRAM: "g",
  LITER: "L",
  METER: "m",
};

function formatStock(value: string, unit: string) {
  const text = Number(value).toLocaleString("tr-TR", {
    maximumFractionDigits: 3,
  });
  return `${text} ${unitShort[unit] ?? ""}`.trim();
}

function useProductSearch(term: string, by: "name" | "barcode", minLength: number) {
  const q = term.trim();
  const active = q.length >= minLength;

  const [state, setState] = useState<{ key: string; products: Match[] }>({
    key: "",
    products: [],
  });

  const key = `${by}:${q}`;

  useEffect(() => {
    if (!active) return;

    const controller = new AbortController();

    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/products/search?by=${by}&q=${encodeURIComponent(q)}`,
          { signal: controller.signal },
        );

        if (!response.ok) throw new Error("search failed");

        const data = (await response.json()) as { products: Match[] };
        setState({ key, products: data.products });
      } catch {
        if (!controller.signal.aborted) {
          setState({ key, products: [] });
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [active, by, q, key]);

  return {
    results: active && state.key === key ? state.products : [],
    loading: active && state.key !== key,
  };
}

function MatchRow({ product }: { product: Match }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white/70 px-3 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-gray-900">
          {product.name}
          {!product.active && (
            <span className="ml-2 rounded bg-gray-200 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">
              Pasif
            </span>
          )}
        </p>
        <p className="mt-0.5 text-xs text-gray-500">
          {product.category ?? "Kategorisiz"} · Stok:{" "}
          {formatStock(product.stock, product.unit)}
          {product.barcodes.length > 0 && (
            <span className="font-mono"> · {product.barcodes[0]}</span>
          )}
        </p>
      </div>

      <div className="flex gap-2">
        <Link
          href={`/products/${product.id}/stock`}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800"
        >
          Stok ekle
        </Link>
        <Link
          href={`/products/${product.id}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
        >
          Profil
        </Link>
      </div>
    </li>
  );
}

export default function ProductIdentityFields({
  initialName = "",
}: {
  initialName?: string;
}) {
  const [name, setName] = useState(initialName);
  const [barcodes, setBarcodes] = useState("");

  const nameSearch = useProductSearch(name, "name", 2);
  const firstBarcode = barcodes.split(/[\n,;]+/)[0]?.trim() ?? "";
  const barcodeSearch = useProductSearch(firstBarcode, "barcode", 3);

  const normalizedName = name.trim().toLocaleLowerCase("tr-TR");

  const exactNameMatch = nameSearch.results.some(
    (product) => product.name.trim().toLocaleLowerCase("tr-TR") === normalizedName,
  );

  const barcodeMatches = barcodeSearch.results.filter((product) =>
    product.barcodes.includes(firstBarcode),
  );

  return (
    <>
      <div className="space-y-2">
        <label htmlFor="name" className="text-sm font-medium">
          Ürün adı *
        </label>
        <input
          id="name"
          name="name"
          type="text"
          required
          minLength={2}
          maxLength={150}
          autoComplete="off"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Örn. Tam yağlı süt"
          className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
        />

        {nameSearch.loading && (
          <p className="text-xs text-gray-400">Benzer ürünler aranıyor...</p>
        )}

        {nameSearch.results.length > 0 && (
          <div
            className={`space-y-3 rounded-xl border p-3 ${
              exactNameMatch
                ? "border-amber-300 bg-amber-50"
                : "border-gray-200 bg-gray-50"
            }`}
          >
            <p
              className={`flex items-center gap-2 text-xs font-semibold ${
                exactNameMatch ? "text-amber-800" : "text-gray-600"
              }`}
            >
              {exactNameMatch && <AlertTriangle size={15} />}
              {exactNameMatch
                ? "Bu isimde bir ürün zaten kayıtlı. Yeni ürün yerine mevcut ürüne stok ekleyebilirsin."
                : "Benzer isimli mevcut ürünler"}
            </p>

            <ul className="space-y-2">
              {nameSearch.results.map((product) => (
                <MatchRow key={product.id} product={product} />
              ))}
            </ul>

            {exactNameMatch && (
              <label className="flex items-start gap-2 text-xs text-amber-900">
                <input
                  type="checkbox"
                  name="confirmDuplicateName"
                  className="mt-0.5 size-4 rounded border-amber-400"
                />
                <span>
                  Bunun farklı bir ürün olduğunu biliyorum (örneğin farklı marka),
                  yine de yeni ürün oluştur.
                </span>
              </label>
            )}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <label
          htmlFor="barcodes"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <Barcode size={17} />
          Barkodlar
        </label>
        <textarea
          id="barcodes"
          name="barcodes"
          rows={3}
          maxLength={2000}
          autoComplete="off"
          value={barcodes}
          onChange={(event) => setBarcodes(event.target.value)}
          placeholder={"Her satıra bir barkod yazın (isteğe bağlı)\n8690000000000"}
          className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
        />
        <p className="text-xs text-gray-500">
          En fazla 20 barkod ekleyebilirsiniz. Her satıra bir barkod yazın;
          virgül ve noktalı virgül de ayraç olarak kullanılabilir.
        </p>

        <button type="button" className="rounded border px-3 py-2 text-sm disabled:opacity-50"
          disabled={barcodes.split(/[\n,;]+/).filter(b => b.trim()).length >= 20}
          onClick={() => {
            const serial = Array.from(crypto.getRandomValues(new Uint8Array(10)), byte => byte % 10).join("");
            setBarcodes(current => [internalBarcode(serial), current.trim()].filter(Boolean).join("\n"));
          }}>İşletme içi barkod üret</button>
        <p className="text-xs">Yalnız mağaza içinde kullanın. Benzersizlik kayıt sırasında kontrol edilir.</p>
        {barcodeMatches.length > 0 && (
          <div className="space-y-3 rounded-xl border border-red-300 bg-red-50 p-3">
            <p className="flex items-center gap-2 text-xs font-semibold text-red-800">
              <AlertTriangle size={15} />
              Bu barkod aşağıdaki üründe zaten kayıtlı. Yeni ürün olarak
              kaydedilemez.
            </p>
            <ul className="space-y-2">
              {barcodeMatches.map((product) => (
                <MatchRow key={product.id} product={product} />
              ))}
            </ul>
          </div>
        )}
      </div>
    </>
  );
}
