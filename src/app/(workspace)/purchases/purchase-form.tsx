"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";

import { createPurchase } from "./actions";
import InvoiceImport from "./invoice-import";
import { withinDeliveryLimit } from "@/lib/delivery-limit";
import Decimal from "decimal.js";
import { calculatePackagePurchase, packageBaseQuantity } from "@/lib/packaging";
import {
  calculatePurchaseLine,
  calculatePurchaseTotals,
} from "@/lib/accounting/purchase-calculator";


type SupplierOption = { id: string; name: string };
type ProductOption = {
  packages?: { id: string; name: string; factor: string }[];
  id: string;
  name: string;
  unit: string;
  purchasePrice: number;
};
type PurchaseLine = ProductOption & {
  packageId?: string;
  quantity: string;
  unitCost: string;
  vatRate: string;
  priceIncludesVat: boolean;
  discountAmount: string;
};

type DeliveryLine = {
  product: ProductOption;
  remaining: string;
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

function StartNewPurchaseButton({ onClick }: { onClick: () => void }) {
  const { pending } = useFormStatus();
  return (
    <button type="button" disabled={pending} className="min-h-11 rounded-lg border border-border px-3" onClick={onClick}>
      Geçmişi kontrol ettim, yeni fatura başlat
    </button>
  );
}

export default function PurchaseForm({
  suppliers,
  order,
  draftScope,
  confirmedRequestKey,
}: {
  suppliers: SupplierOption[];
  order?: { id: string; supplierId: string; lines: DeliveryLine[] };
  draftScope?: string;
  confirmedRequestKey?: string | null;
}) {
  const [supplierId, setSupplierId] = useState(order?.supplierId ?? "");
  const [paidAmount, setPaidAmount] = useState("0");
  const [paymentChannel, setPaymentChannel] = useState("CASH");

  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [invoiceDate, setInvoiceDate] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [dueDate, setDueDate] = useState("");

  useEffect(() => {
    let active = true;
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const part = (name: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === name)?.value || "";
    queueMicrotask(() => {
      if (!active) return;
      try {
        let pendingKey = draftScope ? sessionStorage.getItem(draftScope) : null;
        if (draftScope && pendingKey && pendingKey === confirmedRequestKey) {
          sessionStorage.removeItem(draftScope);
          pendingKey = null;
        }
        setRetrying(Boolean(pendingKey));
        setIdempotencyKey(pendingKey ?? crypto.randomUUID());
      } catch {
        setStorageError(true);
      }
      setInvoiceDate(`${part("year")}-${part("month")}-${part("day")}`);
    });
    return () => { active = false; };
  }, [draftScope, confirmedRequestKey]);

  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [lines, setLines] = useState<PurchaseLine[]>(() =>
    order?.lines.map(({ product, remaining }) => ({
      ...product,
      quantity: remaining,
      unitCost: product.purchasePrice.toFixed(2),
      vatRate: "",
      priceIncludesVat: false,
      discountAmount: "0",
    })) ?? []
  );
  const [searchComplete, setSearchComplete] = useState(false);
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
        if (controller.signal.aborted) return;
        setProducts(data.products);
        setSearchComplete(true);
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

  function addProduct(product: ProductOption, quantity = "1") {
    if (lines.some((line) => line.id === product.id)) return;
    setLines((current) => [
      ...current,
      {
        ...product,
        quantity,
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
    if (line.packageId) {
      const pack = line.packages?.find(pack => pack.id === line.packageId);
      if (!pack) throw new Error("INVALID_LINE");
      packageBaseQuantity(quantity, pack.factor, line.unit);
    }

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
      const pack = line.packages?.find(pack => pack.id === line.packageId);
      if (pack) return calculatePackagePurchase({ count: line.quantity, factor: pack.factor, baseUnit: line.unit,
        packageUnitCost: line.unitCost, vatRate: line.vatRate, priceIncludesVat: line.priceIncludesVat, discountAmount: line.discountAmount });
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


  const exceedsOrder = order && lines.some(line => {
    const allowed = order.lines.find(item => item.product.id === line.id);
    const pack = allowed?.product.packages?.find(item => item.id === line.packageId);
    return !allowed || (line.packageId && !pack) ||
      !withinDeliveryLimit(line.quantity, allowed.product.unit, allowed.remaining, pack?.factor);
  });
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
    <form action={createPurchase} onSubmit={(event) => {
      if (!draftScope) return;
      try {
        // Keep only the request identity, not supplier, invoice, or payment data.
        sessionStorage.setItem(draftScope, idempotencyKey);
      } catch {
        event.preventDefault();
        setStorageError(true);
      }
    }} className="space-y-4 [&_label]:min-w-0 [&_select]:max-w-full">
      {order && <input type="hidden" name="orderId" value={order.id} />}
      {order && <input type="hidden" name="supplierId" value={order.supplierId} />}
      <input
        type="hidden"
        name="idempotencyKey"
        value={idempotencyKey}
      />

      {storageError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
        Yeniden deneme anahtarı saklanamadığı için fatura gönderilemedi. Bu sekmede oturum depolamasına izin verip sayfayı yeniden yükleyin.
      </p>}
      {retrying && <div className="space-y-2 rounded-xl border border-border bg-card p-3">
        <p role="status">Önceki gönderimin sonucu bilinmiyor. Tekrar göndermek için aynı faturanın bilgilerini girin.</p>
        <StartNewPurchaseButton onClick={() => {
          if (!draftScope) return;
          try {
            sessionStorage.removeItem(draftScope);
            setIdempotencyKey(crypto.randomUUID());
            setRetrying(false);
          } catch {
            setStorageError(true);
          }
        }} />
      </div>}

      <section className="grid gap-3 rounded-2xl border border-gray-200 bg-white p-4 sm:grid-cols-2 md:grid-cols-3">
        <h3 className="font-semibold sm:col-span-2 md:col-span-3">Fatura bilgileri</h3>
        <label className="text-sm font-medium text-gray-700">
          Tedarikçi <span aria-hidden="true">*</span>
          <select
            name={order ? undefined : "supplierId"}
            disabled={Boolean(order)}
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
          Fatura numarası {order && <span aria-hidden="true">*</span>}
          <input
            name="invoiceNumber"
            value={invoiceNumber}
            onChange={event => setInvoiceNumber(event.target.value)}
            required={Boolean(order)}
            maxLength={100}
            className="mt-1 w-full rounded-lg border px-3 py-2.5"
          />
        </label>
        <label className="text-sm font-medium text-gray-700">
          Fatura tarihi <span aria-hidden="true">*</span>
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

        {order ? <div className="space-y-2 sm:col-span-2">
          {order.lines.filter(({ product }) => !lines.some(line => line.id === product.id))
            .map(({ product, remaining }) => <button key={product.id} type="button"
              className="block min-h-10 rounded-lg border px-3 text-left text-sm underline" onClick={() => addProduct(product, remaining)}>
              {product.name} · {remaining} {product.unit} geri ekle
            </button>)}
        </div> : <div className="min-w-0 text-sm font-medium text-gray-700 sm:col-span-2">
          <label htmlFor="purchase-search">Ürün ara</label>
          <input
            id="purchase-search"
            type="search"
            aria-describedby="purchase-search-status"
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            value={query}
            onChange={(event) => {
              setSearchComplete(false);
              setQuery(event.target.value);
              setProducts([]);
              setSearchError("");
            }}
            aria-label="Ürün adı veya barkod ile ara" placeholder="Ürün adı veya barkod"
            autoComplete="off"
            className="mt-1 w-full rounded-lg border px-3 py-2.5"
          />
          <p id="purchase-search-status" role="status" className="mt-1 text-xs text-gray-600">
            {query.trim().length < 2 ? "En az 2 karakter girin." : searchError ? null : !searchComplete ? "Aranıyor…" : products.length ? `${products.length} ürün bulundu.` : "Ürün bulunamadı."}
          </p>
          {searchError && <p role="alert" className="mt-1 text-xs text-red-700">{searchError}</p>}
          {products.length > 0 && (
            <ul className="mt-1 max-h-52 overflow-y-auto rounded-lg border bg-white shadow-sm">
              {products.map((product) => (
                <li key={product.id}>
                  <button
                    type="button"
                    onClick={() => addProduct(product)}
                    className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-emerald-50"
                  >
                    <span>{product.name}</span>
                    <span className="text-gray-500">{product.unit}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>}
      </section>

      {!order && <InvoiceImport existingIds={lines.map(line => line.id)} onApply={(imported, document) => {
        const ids = new Set(lines.map(line => line.id));
        if (lines.length + imported.length > 100 || imported.some(line => ids.has(line.id))) return false;
        if (document) {
          if (lines.length || (invoiceNumber && invoiceNumber !== document.invoiceNumber)) return false;
          const matches = suppliers.filter(s => s.name === document.supplierName);
          if (supplierId && matches.length === 1 && matches[0].id !== supplierId) return false;
          setInvoiceNumber(document.invoiceNumber);
          setInvoiceDate(document.invoiceDate);
          if (dueDate && dueDate < document.invoiceDate) setDueDate("");
          if (!supplierId && matches.length === 1) setSupplierId(matches[0].id);
        }
        setLines(current => {
          const existing = new Set(current.map(line => line.id));
          return current.length + imported.length > 100 || imported.some(line => existing.has(line.id)) ? current : [...current, ...imported];
        });
        return true;
      }} disabled={retrying || storageError} />}

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 p-5">
          <h3 className="font-semibold">Fatura kalemleri <span className="font-normal text-muted-foreground">({lines.length})</span></h3>
        </div>
        {lines.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">
            {order ? "Teslim edilecek kalem seçilmedi." : "Faturaya ürün eklemek için ürün ara."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full max-xl:block max-xl:[&_thead]:sr-only max-xl:[&_tbody]:block max-xl:[&_td]:min-w-0 max-xl:[&_td]:p-1 max-xl:[&_input]:w-full max-xl:[&_select]:w-full max-xl:[&_tfoot]:block max-xl:[&_tfoot_tr]:flex max-xl:[&_tfoot_tr]:justify-between max-xl:[&_tfoot_tr]:p-3 text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th scope="col" className="px-5 py-3">Ürün</th>
                  <th scope="col" className="px-5 py-3">Miktar</th>
                  <th scope="col" className="px-5 py-3">Birim alış fiyatı</th>
                  <th scope="col" className="px-3 py-3">KDV %</th>
                  <th scope="col" className="px-3 py-3">Fiyat türü</th>
                  <th scope="col" className="px-3 py-3">İskonto (TL)</th>
                  <th scope="col" className="px-5 py-3 text-right">Satır toplamı</th>
                  <th scope="col" className="px-5 py-3"><span className="sr-only">İşlem</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {lines.map((line) => {
                  const calculated = calculateLine(line);
                  return (
                    <tr key={line.id} className="max-xl:grid max-xl:grid-cols-2 max-xl:gap-2 max-xl:p-3 max-xl:[&>td]:p-1 max-xl:[&_input]:w-full max-xl:[&_select]:w-full sm:max-xl:grid-cols-4 max-xl:[&>td:first-child]:col-span-full">
                      <td className="px-3 py-3 font-medium"><span className="mb-1 block text-xs font-medium text-gray-600 xl:hidden">Ürün</span>{line.name}
                        <small className="block text-xs text-gray-600">Kayıtlı alış: {money(line.purchasePrice)} / {line.unit}</small>
                        {(line.packages?.length ?? 0) > 0 && <select aria-label={`${line.name} alış birimi`} value={line.packageId || ""} onChange={event => updateLine(line.id, { packageId: event.target.value || undefined, quantity: "1", unitCost: event.target.value ? "" : line.purchasePrice.toFixed(2) })} className="mt-1 block max-w-56 rounded border bg-background p-1 text-xs">
                          <option value="">Temel birim ({line.unit})</option>{line.packages!.map(pack => <option key={pack.id} value={pack.id}>{pack.name} = {pack.factor} {line.unit}</option>)}
                        </select>}
                        {line.packageId && calculated && <small className="block text-xs font-normal text-gray-500">Stok girişi: {calculated.quantity.toString()} {line.unit} · fiyat ambalaj başına</small>}
                      </td>
                      <td className="px-3 py-3"><span className="mb-1 block text-xs font-medium text-gray-600 xl:hidden">Miktar</span>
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
                      <td className="px-3 py-3"><span className="mb-1 block text-xs font-medium text-gray-600 xl:hidden">Birim alış fiyatı</span>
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
                      <td className="px-3 py-3"><span className="mb-1 block text-xs font-medium text-gray-600 xl:hidden">KDV %</span>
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

                      <td className="px-3 py-3"><span className="mb-1 block text-xs font-medium text-gray-600 xl:hidden">Fiyat türü</span>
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

                      <td className="px-3 py-3"><span className="mb-1 block text-xs font-medium text-gray-600 xl:hidden">İskonto (TL)</span>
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

                      <td className="px-3 py-3 text-right tabular-nums"><span className="mb-1 block text-xs font-medium text-gray-600 xl:hidden">Satır toplamı</span>
                        {calculated
                          ? money(calculated.lineTotal.toNumber())
                          : "—"}
                        {calculated && (
                          <div className="mt-1 text-xs text-gray-500">
                            KDV: {money(calculated.vatAmount.toNumber())}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => setLines((current) => current.filter((item) => item.id !== line.id))}
                          aria-label={line.name + " kalemini kaldır"} className="min-h-10 rounded-lg border border-red-200 px-3 text-sm font-medium text-red-700 hover:underline"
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
                  <td className="px-3 py-3 text-right font-bold">{totals ? money(totals.total.toNumber()) : "—"}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-5">
        <h3 className="mb-4 border-b pb-3 font-semibold text-emerald-900">Fatura özeti</h3>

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

          {exceedsOrder && <p role="alert">Teslim miktarı geçersiz veya siparişin kalan miktarını aşıyor.</p>}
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
            ...(line.packageId ? { packageId: line.packageId } : {}),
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
        <h3 className="font-semibold md:col-span-3">Ödeme bilgileri</h3>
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
          <p aria-live="polite" className="mt-1 text-2xl font-bold tabular-nums">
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
              Boolean(exceedsOrder) ||
              !supplierId ||
              !invoiceDate ||
              !idempotencyKey ||
              storageError ||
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
