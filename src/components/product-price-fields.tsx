"use client";

import { useState } from "react";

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

  const purchaseNumber = Number(purchase) || 0;
  const saleNumber = Number(sale) || 0;
  const profit = saleNumber - purchaseNumber;
  const margin = saleNumber > 0 ? (profit / saleNumber) * 100 : 0;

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
            defaultValue={vatRate}
            inputMode="decimal"
            className={inputClass}
          />
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 sm:p-5">
        <div className="mb-4">
          <p className="text-sm font-semibold text-gray-800">Anlık kârlılık önizlemesi</p>
          <p className="mt-1 text-xs text-gray-500">
            Girdiğin alış ve satış fiyatlarına göre hesaplanır.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-white p-4">
            <p className="text-xs text-gray-500">Birim kâr</p>
            <p className={`mt-2 text-xl font-bold tabular-nums ${profit < 0 ? "text-red-700" : "text-emerald-700"}`}>
              {money(profit)}
            </p>
          </div>

          <div className="rounded-xl bg-white p-4">
            <p className="text-xs text-gray-500">Kâr marjı</p>
            <p className={`mt-2 text-xl font-bold tabular-nums ${margin < 0 ? "text-red-700" : "text-emerald-700"}`}>
              %{margin.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}
            </p>
          </div>

          <div className="rounded-xl bg-white p-4">
            <p className="text-xs text-gray-500">Alış fiyatına göre fark</p>
            <p className={`mt-2 text-xl font-bold tabular-nums ${profit < 0 ? "text-red-700" : "text-emerald-700"}`}>
              %{purchaseNumber > 0
                ? ((profit / purchaseNumber) * 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 })
                : "0"}
            </p>
          </div>
        </div>

        {saleNumber > 0 && profit < 0 && (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            Dikkat: Satış fiyatı alış fiyatından düşük. Bu fiyatla ürün başına zarar edersin.
          </p>
        )}
      </div>
    </section>
  );
}
