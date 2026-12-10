"use client";

import { useEffect, useState } from "react";
import { createPurchase } from "./actions";

type SupplierOption = { id: string; name: string };
type ProductOption = {
  id: string;
  name: string;
  unit: string;
  purchasePrice: number;
};
type PurchaseLine = ProductOption & { quantity: string; unitCost: string };

const money = (value: number) =>
  value.toLocaleString("tr-TR", { style: "currency", currency: "TRY" });

export default function PurchaseForm({
  suppliers,
}: {
  suppliers: SupplierOption[];
}) {
  const [supplierId, setSupplierId] = useState("");
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [lines, setLines] = useState<PurchaseLine[]>([]);
  const [searchError, setSearchError] = useState("");

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/purchases/products/search?q=${encodeURIComponent(q)}`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error("product search failed");
        const data = (await response.json()) as { products: ProductOption[] };
        setProducts(data.products);
        setSearchError("");
      } catch {
        if (!controller.signal.aborted) {
          setProducts([]);
          setSearchError("Ürün araması yapılamadı.");
        }
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  function addProduct(product: ProductOption) {
    if (lines.some((line) => line.id === product.id)) return;
    setLines((current) => [
      ...current,
      {
        ...product,
        quantity: product.unit === "PIECE" ? "1" : "1",
        unitCost: product.purchasePrice.toFixed(2),
      },
    ]);
    setProducts([]);
    setQuery("");
  }

  const total = lines.reduce((sum, line) => {
    const quantity = Number(line.quantity.replace(",", "."));
    const unitCost = Number(line.unitCost.replace(",", "."));
    return sum + (Number.isFinite(quantity * unitCost) ? quantity * unitCost : 0);
  }, 0);

  return (
    <form action={createPurchase} className="space-y-6">
      <section className="grid gap-4 rounded-2xl border border-gray-200 bg-white p-5 md:grid-cols-3">
        <label className="text-sm font-medium text-gray-700">
          Tedarikçi
          <select
            name="supplierId"
            required
            value={supplierId}
            onChange={(event) => setSupplierId(event.target.value)}
            className="mt-1 w-full rounded-lg border px-3 py-2.5"
          >
            <option value="">Tedarikçi seçin</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-gray-700">
          Fatura numarası
          <input
            name="invoiceNumber"
            maxLength={100}
            className="mt-1 w-full rounded-lg border px-3 py-2.5"
          />
        </label>
        <div className="text-sm font-medium text-gray-700">
          Ürün ara
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setProducts([]);
              setSearchError("");
            }}
            placeholder="Ürün adı veya barkod"
            autoComplete="off"
            className="mt-1 w-full rounded-lg border px-3 py-2.5"
          />
          {searchError && <p role="alert" className="mt-1 text-xs text-red-700">{searchError}</p>}
          {products.length > 0 && (
            <ul className="mt-1 max-h-52 overflow-y-auto rounded-lg border bg-white shadow-sm">
              {products.map((product) => (
                <li key={product.id}>
                  <button
                    type="button"
                    onClick={() => addProduct(product)}
                    className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-emerald-50"
                  >
                    <span>{product.name}</span>
                    <span className="text-gray-500">{product.unit}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 p-5">
          <h2 className="font-semibold">Fatura kalemleri</h2>
        </div>
        {lines.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">
            Faturaya ürün eklemek için ürün ara.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-5 py-3">Ürün</th>
                  <th className="px-5 py-3">Miktar</th>
                  <th className="px-5 py-3">Birim alış fiyatı</th>
                  <th className="px-5 py-3 text-right">Satır toplamı</th>
                  <th className="px-5 py-3"> </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {lines.map((line) => {
                  const quantity = Number(line.quantity.replace(",", "."));
                  const unitCost = Number(line.unitCost.replace(",", "."));
                  return (
                    <tr key={line.id}>
                      <td className="px-5 py-4 font-medium">{line.name}</td>
                      <td className="px-5 py-4">
                        <input
                          aria-label={`${line.name} miktarı`}
                          inputMode="decimal"
                          value={line.quantity}
                          onChange={(event) =>
                            setLines((current) =>
                              current.map((item) =>
                                item.id === line.id
                                  ? { ...item, quantity: event.target.value }
                                  : item,
                              ),
                            )
                          }
                          className="w-28 rounded-lg border px-2 py-2"
                        />
                      </td>
                      <td className="px-5 py-4">
                        <input
                          aria-label={`${line.name} alış fiyatı`}
                          inputMode="decimal"
                          value={line.unitCost}
                          onChange={(event) =>
                            setLines((current) =>
                              current.map((item) =>
                                item.id === line.id
                                  ? { ...item, unitCost: event.target.value }
                                  : item,
                              ),
                            )
                          }
                          className="w-32 rounded-lg border px-2 py-2"
                        />
                      </td>
                      <td className="px-5 py-4 text-right tabular-nums">
                        {money(Number.isFinite(quantity * unitCost) ? quantity * unitCost : 0)}
                      </td>
                      <td className="px-5 py-4">
                        <button
                          type="button"
                          onClick={() => setLines((current) => current.filter((item) => item.id !== line.id))}
                          className="text-xs font-medium text-red-700 hover:underline"
                        >
                          Kaldır
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t bg-gray-50">
                <tr>
                  <td colSpan={3} className="px-5 py-4 font-semibold">Fatura toplamı</td>
                  <td className="px-5 py-4 text-right font-bold">{money(total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <input type="hidden" name="items" value={JSON.stringify(lines.map(({ id, quantity, unitCost }) => ({ productId: id, quantity, unitCost })))} />

      <section className="grid gap-4 rounded-2xl border border-gray-200 bg-white p-5 md:grid-cols-3">
        <label className="text-sm font-medium text-gray-700">
          Peşin ödenen tutar
          <input
            name="paidAmount"
            inputMode="decimal"
            defaultValue="0"
            className="mt-1 w-full rounded-lg border px-3 py-2.5"
          />
        </label>
        <label className="text-sm font-medium text-gray-700">
          Ödeme yöntemi
          <select name="method" className="mt-1 w-full rounded-lg border px-3 py-2.5">
            <option value="CASH">Nakit</option>
            <option value="CARD">Kart</option>
          </select>
        </label>
        <div className="flex items-end">
          <button
            disabled={!supplierId || lines.length === 0}
            className="w-full rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-gray-300"
          >
            Alış faturasını kaydet
          </button>
        </div>
      </section>
    </form>
  );
}
