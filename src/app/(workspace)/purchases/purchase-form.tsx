"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";

import { createPurchase } from "./actions";
import Decimal from "decimal.js";
import {
  calculatePurchaseLine,
  calculatePurchaseTotals,
} from "@/lib/accounting/purchase-calculator";


type SupplierOption = { id: string; name: string };
type ProductOption = {
  id: string;
  name: string;
  unit: string;
  purchasePrice: number;
};
type PurchaseLine = ProductOption & {
  quantity: string;
  unitCost: string;
  vatRate: string;
  priceIncludesVat: boolean;
  discountAmount: string;
};

const money = (value: number) =>
  value.toLocaleString("tr-TR", { style: "currency", currency: "TRY" });

function PurchaseSubmitButton({
  disabled,
}: {
  disabled: boolean;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={disabled || pending}
      className="w-full rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {pending ? "Fatura kaydediliyor..." : "Alış faturasını kaydet"}
    </button>
  );
}

export default function PurchaseForm({
  suppliers,
}: {
  suppliers: SupplierOption[];
}) {
  const [supplierId, setSupplierId] = useState("");
  const [paidAmount, setPaidAmount] = useState("0");
  const [paymentChannel, setPaymentChannel] = useState("CASH");

  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [invoiceDate, setInvoiceDate] = useState("");
  const [dueDate, setDueDate] = useState("");

  useEffect(() => {
    setIdempotencyKey(crypto.randomUUID());

    const now = new Date();
    const localDate = new Date(
      now.getTime() - now.getTimezoneOffset() * 60000
    ).toISOString().slice(0, 10);

    setInvoiceDate(localDate);
  }, []);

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
        vatRate: "",
        priceIncludesVat: false,
        discountAmount: "0",

      },
    ]);
    setProducts([]);
    setQuery("");
  }

  function updateLine(
    id: string,
    changes: Partial<PurchaseLine>
  ) {
    setLines(current =>
      current.map(line =>
        line.id === id ? { ...line, ...changes } : line
      )
    );
  }

  function calculationInput(line: PurchaseLine) {
    const quantity = line.quantity.trim().replace(",", ".");
    const unitCost = line.unitCost.trim().replace(",", ".");
    const vatRate = line.vatRate.trim().replace(",", ".");
    const discountAmount = line.discountAmount.trim().replace(",", ".");

    if (
      !/^\d{1,9}(\.\d{1,3})?$/.test(quantity) ||
      !/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(unitCost) ||
      !/^\d{1,3}(\.\d{1,2})?$/.test(vatRate) ||
      !/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(discountAmount) ||
      new Decimal(unitCost).lte(0) ||
      (line.unit === "PIECE" && !new Decimal(quantity).isInteger())
    ) {
      throw new Error("INVALID_LINE");
    }

    return {
      quantity,
      unitCost,
      vatRate,
      priceIncludesVat: line.priceIncludesVat,
      discountAmount,
    };
  }

  function calculateLine(line: PurchaseLine) {
    try {
      return calculatePurchaseLine(calculationInput(line));
    } catch {
      return null;
    }
  }

  const totals = (() => {
    try {
      return calculatePurchaseTotals(lines.map(calculationInput));
    } catch {
      return null;
    }
  })();


  const normalizedPaid = paidAmount.trim().replace(",", ".");

  const paid = /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(normalizedPaid)
    ? new Decimal(normalizedPaid)
    : null;

  const validPayment =
    totals !== null &&
    paid !== null &&
    paid.gte(0) &&
    paid.lte(totals.total);

  const remainingBalance = totals && validPayment && paid
    ? totals.total.minus(paid)
    : null;

  return (
    <form action={createPurchase} className="space-y-6">
      <input
        type="hidden"
        name="idempotencyKey"
        value={idempotencyKey}
      />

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
        <label className="text-sm font-medium text-gray-700">
          Fatura tarihi
          <input
            type="date"
            name="invoiceDate"
            required
            value={invoiceDate}
            onChange={(event) => {
              const value = event.target.value;
              setInvoiceDate(value);
              if (dueDate && dueDate < value) setDueDate("");
            }}
            className="mt-1 w-full rounded-lg border px-3 py-2.5"
          />
        </label>

        <label className="text-sm font-medium text-gray-700">
          Vade tarihi
          <input
            type="date"
            name="dueDate"
            min={invoiceDate}
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
            className="mt-1 w-full rounded-lg border px-3 py-2.5"
          />
          <span className="mt-1 block text-xs text-gray-500">
            İsteğe bağlı
          </span>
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
            <table className="w-full min-w-[1150px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-5 py-3">Ürün</th>
                  <th className="px-5 py-3">Miktar</th>
                  <th className="px-5 py-3">Birim alış fiyatı</th>
                  <th className="px-3 py-3">KDV %</th>
                  <th className="px-3 py-3">Fiyat türü</th>
                  <th className="px-3 py-3">İskonto (TL)</th>
                  <th className="px-5 py-3 text-right">Satır toplamı</th>
                  <th className="px-5 py-3"> </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {lines.map((line) => {
                  const calculated = calculateLine(line);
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
                      <td className="px-3 py-4">
                        <input
                          aria-label={`${line.name} KDV oranı`}
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          required
                          placeholder="%"
                          value={line.vatRate}
                          onChange={event =>
                            updateLine(line.id, {
                              vatRate: event.target.value,
                            })
                          }
                          className="w-20 rounded-lg border px-2 py-2"
                        />
                      </td>

                      <td className="px-3 py-4">
                        <select
                          aria-label={`${line.name} fiyat türü`}
                          value={line.priceIncludesVat ? "included" : "excluded"}
                          onChange={event =>
                            updateLine(line.id, {
                              priceIncludesVat: event.target.value === "included",
                            })
                          }
                          className="rounded-lg border px-2 py-2"
                        >
                          <option value="excluded">KDV hariç</option>
                          <option value="included">KDV dahil</option>
                        </select>
                      </td>

                      <td className="px-3 py-4">
                        <input
                          aria-label={`${line.name} iskonto tutarı`}
                          inputMode="decimal"
                          value={line.discountAmount}
                          onChange={event =>
                            updateLine(line.id, {
                              discountAmount: event.target.value,
                            })
                          }
                          className="w-24 rounded-lg border px-2 py-2"
                        />
                      </td>

                      <td className="px-5 py-4 text-right tabular-nums">
                        {calculated
                          ? money(calculated.lineTotal.toNumber())
                          : "—"}
                        {calculated && (
                          <div className="mt-1 text-xs text-gray-500">
                            KDV: {money(calculated.vatAmount.toNumber())}
                          </div>
                        )}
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
                  <td colSpan={6} className="px-5 py-4 font-semibold">Fatura toplamı</td>
                  <td className="px-5 py-4 text-right font-bold">{totals ? money(totals.total.toNumber()) : "—"}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="mb-4 font-semibold">Fatura özeti</h2>

        <div className="space-y-3 text-sm">
          <div className="flex justify-between">
            <span>Net mal bedeli</span>
            <strong>{totals ? money(totals.netAmount.toNumber()) : "—"}</strong>
          </div>

          <div className="flex justify-between">
            <span>Toplam KDV</span>
            <strong>{totals ? money(totals.vatAmount.toNumber()) : "—"}</strong>
          </div>

          <div className="flex justify-between border-t pt-4 text-lg">
            <strong>Genel toplam</strong>
            <strong className="text-emerald-700">
              {totals ? money(totals.total.toNumber()) : "—"}
            </strong>
          </div>

          {lines.length > 0 && !totals && (
            <p role="alert" className="text-sm text-red-700">
              Miktar, fiyat, KDV ve iskonto bilgilerini kontrol edin.
            </p>
          )}
        </div>
      </section>

      <input
        type="hidden"
        name="items"
        value={JSON.stringify(
          lines.map(line => ({
            productId: line.id,
            quantity: line.quantity.trim().replace(",", "."),
            unitCost: line.unitCost.trim().replace(",", "."),
            vatRate: line.vatRate.trim().replace(",", "."),
            priceIncludesVat: line.priceIncludesVat,
            discountAmount: line.discountAmount.trim().replace(",", "."),
          }))
        )}
      />

      <section className="grid gap-4 rounded-2xl border border-gray-200 bg-white p-5 md:grid-cols-3">
        <label className="text-sm font-medium text-gray-700">
          Peşin ödenen tutar
          <input
            name="paidAmount"
            inputMode="decimal"
            value={paidAmount}
            onChange={event => setPaidAmount(event.target.value)}
            className="mt-1 w-full rounded-lg border px-3 py-2.5"
          />
        </label>
        <label className="text-sm font-medium text-gray-700">
          Ödeme yöntemi
          <select
            name="paymentChannel"
            value={paymentChannel}
            onChange={event => setPaymentChannel(event.target.value)}
            className="mt-1 w-full rounded-lg border px-3 py-2.5"
          >
            <option value="CASH">Nakit</option>
            <option value="BANK_TRANSFER">Havale / EFT</option>
            <option value="DEBIT_CARD">Banka kartı</option>
            <option value="CREDIT_CARD">Kredi kartı</option>
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <button
            type="button"
            onClick={() => setPaidAmount("0")}
            className="rounded-lg border px-3 py-2 text-sm"
          >
            Vadeli alış
          </button>

          <button
            type="button"
            disabled={!totals}
            onClick={() => {
              if (totals) setPaidAmount(totals.total.toFixed(2));
            }}
            className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
          >
            Tamamını öde
          </button>
        </div>

        <div className="rounded-xl border p-4 md:col-span-3">
          <p className="text-sm text-gray-500">
            Bu faturadan kalan tedarikçi borcu
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums">
            {remainingBalance
              ? money(remainingBalance.toNumber())
              : "—"}
          </p>

          {totals && !validPayment && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              Ödeme tutarı geçersiz veya fatura toplamından büyük.
            </p>
          )}
        </div>

        <div className="flex items-end">
          <PurchaseSubmitButton
            disabled={
              !supplierId ||
              !invoiceDate ||
              !idempotencyKey ||
              lines.length === 0 ||
              !totals ||
              !validPayment ||
              Boolean(dueDate && dueDate < invoiceDate)

            }
          />
        </div>
      </section>
    </form>
  );
}
