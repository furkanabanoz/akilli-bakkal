"use client";

import { useState } from "react";
import { pricingPreview, recommendedGrossPrice } from "@/lib/pricing-preview";

type Props = {
  purchasePrice: string;
  salePrice: string;
  vatRate: string;
};

function money(value: number) {
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

export default function ProductPriceFields({
  purchasePrice,
  salePrice,
  vatRate,
}: Props) {
  const [purchase, setPurchase] = useState(purchasePrice);
  const [sale, setSale] = useState(salePrice);

  const [vat, setVat] = useState(vatRate);
  const [target, setTarget] = useState("");
  const [discount, setDiscount] = useState("");
  const [mode, setMode] = useState<"markup" | "margin">("markup");
  const preview = pricingPreview(purchase, sale, vat, discount || "0");
  const recommendation = recommendedGrossPrice(purchase, vat, target, mode);
  const amount = (value: { toFixed(places: number): string } | null | undefined) => value ? money(Number(value.toFixed(2))) : "—";
  const percent = (value: { toFixed(places: number): string } | null | undefined) => value ? `%${value.toFixed(2)}` : "—";

  const inputClass =
    "w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100";

  return (
    <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7">
      <div>
        <h3 className="font-semibold text-gray-900">Fiyatlandırma</h3>
        <p className="mt-1 text-sm text-gray-500">
          Alış ve satış fiyatlarını güncelle. Kârlılık hesabı otomatik yenilenir.
        </p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor="purchasePrice" className="text-sm font-medium text-gray-700">
            Alış fiyatı (₺) *
          </label>
          <input
            id="purchasePrice"
            name="purchasePrice"
            type="number"
            required
            min="0"
            max="9999999999.99"
            step="0.01"
            value={purchase}
            onChange={(event) => setPurchase(event.target.value)}
            inputMode="decimal"
            className={inputClass}
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="salePrice" className="text-sm font-medium text-gray-700">
            Satış fiyatı (₺) *
          </label>
          <input
            id="salePrice"
            name="salePrice"
            type="number"
            required
            min="0.01"
            max="9999999999.99"
            step="0.01"
            value={sale}
            onChange={(event) => setSale(event.target.value)}
            inputMode="decimal"
            className={inputClass}
          />
        </div>

        <div className="space-y-2 sm:col-span-2">
          <label htmlFor="vatRate" className="text-sm font-medium text-gray-700">
            KDV oranı (%) *
          </label>
          <input
            id="vatRate"
            name="vatRate"
            type="number"
            required
            min="0"
            max="100"
            step="0.01"
            value={vat}
            onChange={event => setVat(event.target.value)}
            inputMode="decimal"
            className={inputClass}
          />
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 sm:p-5">
        <div className="mb-4">
          <p className="text-sm font-semibold text-gray-800">Anlık kârlılık önizlemesi</p>
          <p className="mt-1 text-xs text-gray-500">
            Satış fiyatı KDV dahil, alış maliyeti KDV hariç kabul edilir. KDV hariç satış: {amount(preview?.net)}.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-white p-4">
            <p className="text-xs text-gray-500">Birim kâr</p>
            <p className="mt-2 text-xl font-bold tabular-nums">
              {amount(preview?.profit)}
            </p>
          </div>

          <div className="rounded-xl bg-white p-4">
            <p className="text-xs text-gray-500">Kâr marjı</p>
            <p className="mt-2 text-xl font-bold tabular-nums">
              {percent(preview?.margin)}
            </p>
          </div>

          <div className="rounded-xl bg-white p-4">
            <p className="text-xs text-gray-500">Maliyet üzerine kâr oranı</p>
            <p className="mt-2 text-xl font-bold tabular-nums">
              {percent(preview?.markup)}
            </p>
          </div>
        </div>

        {preview?.profit?.lt(0) && (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            KDV hariç satış bedeli girilen alış maliyetinden düşük.
          </p>
        )}
        {preview && !preview.profit && <p className="mt-2 text-xs">Pozitif bir maliyet girilmeden kârlılık tahmini yapılmaz.</p>}
        {preview?.margin?.gte(0) && preview.margin.lt(10) && <p className="mt-2 text-xs text-amber-700">Önizlemede brüt kâr marjı %10’un altında.</p>}
        <label className="mt-3 block text-sm">Deneme indirimi (birim başına TL) <input className="w-24 rounded border p-1" inputMode="decimal" value={discount} onChange={event => setDiscount(event.target.value)} /></label>
        {discount && !preview && <p className="text-sm">Önizleme için indirim satış fiyatından düşük olmalıdır.</p>}
        <div className="mt-4 flex flex-wrap items-end gap-2 text-sm">
          <label>Hedef türü <select className="rounded border p-1" value={mode} onChange={event => setMode(event.target.value === "margin" ? "margin" : "markup")}>
            <option value="markup">Maliyet üzerine oran</option><option value="margin">Satış marjı</option>
          </select></label>
          <label>Hedef (%) <input className="w-24 rounded border p-1" inputMode="decimal" value={target} onChange={event => setTarget(event.target.value)} /></label>
          {recommendation && <button type="button" className="rounded border px-2 py-1" onClick={() => setSale(recommendation)}>
            {money(Number(recommendation))} fiyatını forma al
          </button>}
        </div>
      </div>
    </section>
  );
}
