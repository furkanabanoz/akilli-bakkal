import Link from "next/link";
import { randomUUID } from "node:crypto";
import { wasteDetails } from "@/lib/waste-reasons";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  PackageMinus,
  PackagePlus,
  AlertTriangle,
  CheckCircle2,
  History,
  TrendingUp,
  ClipboardCheck,
  Boxes,
  Wallet,
} from "lucide-react";

import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import {
  formatMoney,
  formatQty,
  movementTypeLabels,
  unitShort,
} from "@/lib/product-labels";
import {
  reasonLabels,
  removeReasons,
  stockErrorMessages,
} from "@/lib/stock";
import type { StockErrorCode } from "@/lib/stock";
import {
  addStockAction,
  removeStockAction,
  setStockCountAction,
} from "./actions";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    success?: string;
    before?: string;
    after?: string;
    error?: string;
    form?: string;
  }>;
};

export default async function StockPage({ params, searchParams }: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/products");
  const [{ id }, query] = await Promise.all([params, searchParams]);

  const product = await prisma.product.findFirst({
    where: {
      id,
      storeId: user.storeId,
    },
    select: {
      id: true,
      name: true,
      unit: true,
      active: true,
      purchasePrice: true,
      minStock: true,
      inventory: {
        select: {
          quantity: true,
          averageCost: true,
          inventoryValue: true,
        },
      },
    },
  });

  if (!product) {
    notFound();
  }

  const movements = await prisma.stockMovement.findMany({
    where: {
      productId: product.id,
      storeId: user.storeId,
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 20,
    include: {
      user: {
        select: {
          name: true,
        },
      },
    },
  });

  const stock = Number(product.inventory?.quantity ?? 0);
  const minimum = Number(product.minStock);
  const purchasePrice = Number(product.purchasePrice);

  const isValued =
    product.inventory?.averageCost != null &&
    product.inventory?.inventoryValue != null;

  const stockValue = isValued
    ? Number(product.inventory!.inventoryValue)
    : stock * purchasePrice;
  const isEmpty = stock <= 0;
  const isLow = !isEmpty && minimum > 0 && stock <= minimum;
  const isCritical = isEmpty || isLow;

  const replenishment = Math.max(0, minimum - stock);

  const stockProgress =
    minimum > 0
      ? Math.min(100, (stock / minimum) * 100)
      : stock > 0
        ? 100
        : 0;

  const short = unitShort[product.unit] ?? product.unit;
  const isPiece = product.unit === "PIECE";

  const errorText = query.error
    ? stockErrorMessages[query.error as StockErrorCode] ??
      "İşlem kaydedilemedi. Lütfen tekrar dene."
    : null;

  const inputClass =
    "min-w-0 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base tabular-nums sm:text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600";

  const movementDate = (date: Date) =>
    new Intl.DateTimeFormat("tr-TR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "Europe/Istanbul",
    }).format(date);

  return (
    <main data-ui-page="products" className="min-h-screen bg-background text-foreground">
      {/* HEADER */}
      <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-4 border-b border-gray-200 bg-white px-4 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <Link
            href={`/products/${product.id}`}
            aria-label="Ürün profiline dön"
            className="rounded-xl border border-gray-200 p-2 text-gray-600 transition hover:bg-gray-50"
          >
            <ArrowLeft size={19} />
          </Link>

          <div>
            <h1 className="text-lg font-bold">Stok yönetimi</h1>
            <p className="text-xs text-gray-600">{product.name}</p>
          </div>
        </div>

        <nav aria-label="Stok yönetimi bölümleri" className="flex flex-wrap gap-2 text-sm font-medium">
          <a href="#stock-in" className="inline-flex min-h-11 items-center rounded-lg border px-3 hover:bg-muted">Stok ekle</a>
          <a href="#stock-out" className="inline-flex min-h-11 items-center rounded-lg border px-3 hover:bg-muted">Stok çıkar</a>
          <a href="#stock-count" className="inline-flex min-h-11 items-center rounded-lg border px-3 hover:bg-muted">Fiziksel sayım</a>
          <a href="#stock-history" className="inline-flex min-h-11 items-center rounded-lg border px-3 hover:bg-muted">Hareket geçmişi</a>
        </nav>
      </header>

      <div className="mx-auto max-w-7xl space-y-4 p-3 sm:p-5">
        {/* SUCCESS MESSAGE */}
        {query.success && query.before && query.after && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            <CheckCircle2 size={20} className="mt-0.5 shrink-0" />

            <div>
              <p className="font-semibold">
                {query.success === "in"
                  ? "Stok girişi başarıyla kaydedildi."
                  : query.success === "out"
                    ? "Stok çıkışı başarıyla kaydedildi."
                    : "Stok sayımı başarıyla kaydedildi."}
              </p>

              <p className="mt-1">
                {formatQty(query.before)} → {formatQty(query.after)} {short}
              </p>
            </div>
          </div>
        )}

        {/* ERROR MESSAGE */}
        {errorText && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            <AlertTriangle size={20} className="mt-0.5 shrink-0" />

            <div>
              <p className="font-semibold">
                {query.form === "out"
                  ? "Stok çıkışı yapılamadı."
                  : query.form === "count"
                    ? "Stok sayımı kaydedilemedi."
                    : "Stok girişi yapılamadı."}
              </p>
              <p className="mt-1">{errorText}</p>
            </div>
          </div>
        )}

        {/* INACTIVE PRODUCT WARNING */}
        {!product.active && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <AlertTriangle size={20} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">Bu ürün pasif durumda.</p>
              <p className="mt-1">
                Stok işlemleri yapabilirsin ancak ürün satış ekranında
                görünmez.
              </p>
            </div>
          </div>
        )}

        {/* STOCK SUMMARY */}
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Stok özeti</h2>
              <p className="mt-1 text-sm text-gray-600">
                Ürünün güncel stok durumu ve maliyet bilgileri.
              </p>
            </div>

            <span
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${
                isEmpty
                  ? "bg-red-100 text-red-700"
                  : isLow
                    ? "bg-amber-100 text-amber-800"
                    : "bg-emerald-100 text-emerald-800"
              }`}
            >
              {isCritical ? (
                <AlertTriangle size={14} />
              ) : (
                <CheckCircle2 size={14} />
              )}

              {isEmpty
                ? "Stok tükendi"
                : isLow
                  ? "Kritik stok"
                  : "Stok yeterli"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
            {/* CURRENT STOCK */}
            <div className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-600">
                  Mevcut stok
                </p>
                <span className="rounded-xl bg-blue-50 p-2 text-blue-700">
                  <Boxes size={20} />
                </span>
              </div>

              <p className="mt-2 text-xl [overflow-wrap:anywhere] sm:text-2xl font-bold tabular-nums">
                {formatQty(stock, product.unit)}
              </p>

              <p className="mt-2 text-xs text-gray-600">
                Sistemde kayıtlı güncel miktar
              </p>
            </div>

            {/* MINIMUM STOCK */}
            <div className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-600">
                  Minimum stok
                </p>
                <span className="rounded-xl bg-amber-50 p-2 text-amber-700">
                  <AlertTriangle size={20} />
                </span>
              </div>

              <p className="mt-2 text-xl [overflow-wrap:anywhere] sm:text-2xl font-bold tabular-nums">
                {formatQty(minimum, product.unit)}
              </p>

              <p className="mt-2 text-xs text-gray-600">
                {minimum > 0
                  ? isCritical
                    ? `Minimum seviyeye ulaşmak için ${formatQty(replenishment, product.unit)} gerekli.`
                    : "Minimum stok seviyesinin üzerindesin."
                  : "Bu ürün için minimum stok belirlenmemiş."}
              </p>
            </div>

            {/* STOCK COST */}
            <div className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-600">
                  Tahmini stok maliyeti
                </p>
                <span className="rounded-xl bg-emerald-50 p-2 text-emerald-700">
                  <Wallet size={20} />
                </span>
              </div>

              <p className="mt-2 text-xl [overflow-wrap:anywhere] sm:text-2xl font-bold tabular-nums">
                {formatMoney(stockValue)}
              </p>

              <p className="mt-2 text-xs text-gray-600">
                Mevcut alış fiyatı × mevcut stok
              </p>
            </div>

            {/* REPLENISHMENT */}
            <div className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-600">
                  Stok tamamlama
                </p>
                <span className="rounded-xl bg-purple-50 p-2 text-purple-700">
                  <TrendingUp size={20} />
                </span>
              </div>

              <p className="mt-2 text-xl [overflow-wrap:anywhere] sm:text-2xl font-bold tabular-nums">
                {formatQty(replenishment, product.unit)}
              </p>

              <p className="mt-2 text-xs text-gray-600">
                Minimum stok seviyesine ulaşmak için gereken miktar
              </p>
            </div>
          </div>
        </section>

        {/* STOCK LEVEL */}
        <section className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Stok seviyesi</h2>
              <p className="mt-1 text-xs text-gray-600">
                Mevcut stok ile minimum stok seviyesinin karşılaştırması.
              </p>
            </div>

            <p className="text-sm font-semibold tabular-nums">
              {minimum > 0
                ? `${Math.round(stockProgress)}%`
                : "Minimum belirlenmedi"}
            </p>
          </div>

          <div className="mt-5 h-3 overflow-hidden rounded-full bg-gray-100">
            <div
              className={`h-full rounded-full transition-all ${
                isEmpty
                  ? "bg-red-500"
                  : isLow
                    ? "bg-amber-500"
                    : "bg-emerald-500"
              }`}
              style={{ width: `${stockProgress}%` }}
            />
          </div>

          <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-gray-600">
            <span>Mevcut: {formatQty(stock, product.unit)}</span>
            <span>Minimum: {formatQty(minimum, product.unit)}</span>
          </div>
        </section>

        {/* STOCK OPERATIONS */}
        <section>
          <div className="mb-4">
            <h2 className="text-lg font-semibold">Stok işlemleri</h2>
            <p className="mt-1 text-sm text-gray-600">
              Stok girişi, satış dışı stok çıkışı ve fiziksel sayım işlemleri.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* STOCK IN */}
            <form
              id="stock-in" aria-label="Stok ekle" action={addStockAction.bind(null, product.id)}
              className="min-w-0 scroll-mt-20 space-y-4 rounded-xl border border-emerald-200 bg-white p-4 shadow-sm sm:p-5"
            >
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <PackagePlus size={22} />
                </span>

                <div>
                  <h3 className="font-semibold">Stok ekle</h3>
                  <p className="text-xs text-gray-600">
                    Yeni gelen ürünü stoğa işle.
                  </p>
                </div>
              </div>

              {isValued && (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
                  <p className="font-semibold text-amber-900">
                    Finansal stok takibi aktif
                  </p>
                  <p className="text-amber-800">
                    Stok girişlerini ilgili finansal işlem üzerinden kaydedin.
                  </p>
                  <Link
                    href="/purchases"
                    className="block font-semibold text-emerald-700 underline"
                  >
                    Tedarikçi alışı oluştur
                  </Link>
                  <Link
                    href="/sales/history"
                    className="block font-semibold text-emerald-700 underline"
                  >
                    Müşteri iadesi oluştur
                  </Link>
                  <p className="text-xs text-amber-800">
                    Sayım fazlası için fiziksel stok sayımı formunu kullanın.
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <label htmlFor="in-quantity" className="text-sm font-medium">
                  Eklenecek miktar ({short}) *
                </label>

                <input
                  id="in-quantity" aria-describedby="in-quantity-hint"
                  name="quantity"
                  type="text"
                  inputMode={isPiece ? "numeric" : "decimal"}
                  required
                  autoComplete="off"
                  placeholder={isPiece ? "Örn. 24" : "Örn. 2,5"}
                  className={inputClass}
                />

                <p id="in-quantity-hint" className="text-xs text-gray-600">
                  {isPiece
                    ? "Adet ürünlerde yalnızca tam sayı girilebilir."
                    : "Ondalık için virgül veya nokta kullanabilirsin (en fazla 3 basamak)."}
                </p>
              </div>

              <div className="space-y-2">
                <label htmlFor="in-note" className="text-sm font-medium">
                  Not (isteğe bağlı)
                </label>

                <input
                  id="in-note"
                  name="note"
                  type="text"
                  maxLength={300}
                  autoComplete="off"
                  placeholder="Örn. Toptancıdan gelen mal, fatura no..."
                  className={inputClass}
                />
              </div>

              <button
                type="submit"
                disabled={isValued}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PackagePlus size={18} />
                Stoğa ekle
              </button>
            </form>

            {/* STOCK OUT */}
            <form
              id="stock-out" aria-label="Stok çıkar" action={removeStockAction.bind(null, product.id)}
              className="min-w-0 scroll-mt-20 space-y-4 rounded-xl border border-red-200 bg-white p-4 shadow-sm sm:p-5"
            >
              <input type="hidden" name="operationId" value={randomUUID()} />
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-xl bg-red-50 text-red-700">
                  <PackageMinus size={22} />
                </span>

                <div>
                  <h3 className="font-semibold">Stok çıkar</h3>
                  <p className="text-xs text-gray-600">
                    Satış dışı çıkışlar (hasar, fire, SKT vb.).
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="out-quantity" className="text-sm font-medium">
                  Çıkarılacak miktar ({short}) *
                </label>

                <input
                  id="out-quantity" aria-describedby="out-quantity-hint"
                  name="quantity"
                  type="text"
                  inputMode={isPiece ? "numeric" : "decimal"}
                  required
                  autoComplete="off"
                  placeholder={isPiece ? "Örn. 3" : "Örn. 0,5"}
                  className={inputClass}
                />

                <p id="out-quantity-hint" className="text-xs text-gray-600">
                  En fazla mevcut stok kadar çıkarılabilir:{" "}
                  {formatQty(stock, product.unit)}
                </p>
              </div>

              <div className="space-y-2">
                <label htmlFor="out-reason" className="text-sm font-medium">
                  Neden *
                </label>

                <select
                  id="out-reason"
                  name="reason"
                  required
                  defaultValue=""
                  className={`${inputClass} bg-white`}
                >
                  <option value="" disabled>
                    Neden seç...
                  </option>
                  <optgroup label="Ayrıntılı fire / zayi">
                    {Object.entries(wasteDetails).map(([code, detail]) => <option key={code} value={`WASTE:${code}`}>{detail.label}</option>)}
                  </optgroup>

                  {removeReasons.map((reason) => (
                    <option key={reason} value={reason}>
                      {reasonLabels[reason]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label htmlFor="out-note" className="text-sm font-medium">
                  Açıklama
                </label>

                <input
                  id="out-note" aria-describedby="out-note-help"
                  name="note"
                  type="text"
                  maxLength={300}
                  autoComplete="off"
                  placeholder="Örn. Hasarlı ambalaj"
                  className={inputClass}
                />
                <p id="out-note-help" className="text-xs text-gray-600">“Diğer” seçildiğinde açıklama zorunludur.</p>
              </div>

              <button
                type="submit"
                disabled={stock <= 0}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PackageMinus size={18} />
                {stock <= 0 ? "Stok yok" : "Stoktan çıkar"}
              </button>
            </form>
          </div>
        </section>

        {/* STOCK COUNT */}
        <section>
          <form
            id="stock-count" aria-label="Fiziksel stok sayımı" action={setStockCountAction.bind(null, product.id)}
            className="min-w-0 scroll-mt-20 space-y-4 rounded-xl border border-blue-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <ClipboardCheck size={22} />
              </span>

              <div>
                <h2 className="font-semibold">Fiziksel stok sayımı</h2>
                <p className="mt-1 text-xs text-gray-600">
                  Raf ve depodaki gerçek miktarı sisteme eşitle.
                </p>
              </div>
            </div>

            <input
              type="hidden"
              name="expectedQuantity"
              value={product.inventory?.quantity.toString() ?? "0"}
            />

            {isValued && (
              <div className="space-y-4 rounded-xl border border-blue-100 bg-blue-50 p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-gray-600">
                      Ortalama birim maliyet
                    </p>
                    <p className="font-semibold">
                      {product.inventory!.averageCost!.toFixed(6)} TL
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-600">
                      Finansal stok değeri
                    </p>
                    <p className="font-semibold">
                      {formatMoney(stockValue)}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="count-unit-cost"
                    className="text-sm font-medium"
                  >
                    Onaylanan birim maliyet (KDV hariç)
                  </label>

                  <input
                    id="count-unit-cost" aria-describedby="count-unit-cost-hint"
                    name="confirmedUnitCost"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="Örn. 15,250000"
                    maxLength={21}
                    className={inputClass}
                  />

                  <p id="count-unit-cost-hint" className="text-xs text-gray-600">
                    Yalnızca sayım fazlasında doldurulması zorunludur.
                    Sayım eksiğinde mevcut ortalama maliyet kullanılır.
                  </p>
                </div>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-[1fr_2fr_auto] lg:items-end">
              <div className="space-y-2">
                <label htmlFor="count-quantity" className="text-sm font-medium">
                  Sayılan miktar ({short}) *
                </label>

                <input
                  id="count-quantity" aria-describedby="count-help"
                  name="quantity"
                  type="text"
                  inputMode={isPiece ? "numeric" : "decimal"}
                  required
                  autoComplete="off"
                  placeholder={isPiece ? "Örn. 24" : "Örn. 2,5"}
                  className={inputClass}
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="count-note" className="text-sm font-medium">
                  Açıklama (isteğe bağlı)
                </label>

                <input
                  id="count-note"
                  name="note"
                  type="text"
                  maxLength={300}
                  autoComplete="off"
                  placeholder="Örn. Aylık stok sayımı"
                  className={inputClass}
                />
              </div>

              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-800"
              >
                <ClipboardCheck size={17} />
                Sayımı kaydet
              </button>
            </div>

            <p id="count-help" className="text-xs leading-5 text-gray-600">
              Sayım sırasında stok değişirse işlem güvenlik için reddedilir.
              Sayım, mevcut miktarı yeni sayılan miktarla değiştirir.
            </p>
          </form>
        </section>

        {/* MOVEMENT HISTORY */}
        <section id="stock-history" className="scroll-mt-20 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-gray-100 p-2.5 text-gray-700">
                <History size={21} />
              </span>

              <div>
                <h2 className="font-semibold">Stok hareket geçmişi</h2>
                <p className="mt-1 text-xs text-gray-600">
                  Bu ürüne ait son 20 stok hareketi.
                </p>
              </div>
            </div>

            <span className="rounded-full bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-600">
              {movements.length} hareket
            </span>
          </div>

          {movements.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <History size={32} className="mx-auto text-gray-300" />

              <h3 className="mt-3 font-semibold text-gray-700">
                Henüz stok hareketi yok
              </h3>

              <p className="mt-1 text-sm text-gray-600">
                Bu ürünle ilgili stok işlemleri burada görünecek.
              </p>
            </div>
          ) : (
            <>
              {/* DESKTOP TABLE */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-600">
                    <tr>
                      <th className="px-5 py-4 font-semibold">Tarih</th>
                      <th className="px-5 py-4 font-semibold">İşlem</th>
                      <th className="px-5 py-4 font-semibold">Miktar</th>
                      <th className="px-5 py-4 font-semibold">Önce → Sonra</th>
                      <th className="px-5 py-4 font-semibold">Açıklama</th>
                      <th className="px-5 py-4 font-semibold">İşlemi yapan</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-100">
                    {movements.map((movement) => {
                      const change = Number(movement.quantityChange);
                      const isPositive = change > 0;
                      const isNegative = change < 0;

                      return (
                        <tr
                          key={movement.id}
                          className="transition hover:bg-gray-50"
                        >
                          <td className="whitespace-nowrap px-5 py-4 text-gray-600">
                            {movementDate(movement.createdAt)}
                          </td>

                          <td className="px-5 py-4">
                            <span
                              className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${
                                isPositive
                                  ? "bg-emerald-50 text-emerald-700"
                                  : isNegative
                                    ? "bg-red-50 text-red-700"
                                    : "bg-gray-100 text-gray-700"
                              }`}
                            >
                              {movementTypeLabels[movement.type] ??
                                movement.type}
                            </span>
                          </td>

                          <td
                            className={`whitespace-nowrap px-5 py-4 font-semibold tabular-nums ${
                              isPositive
                                ? "text-emerald-700"
                                : isNegative
                                  ? "text-red-700"
                                  : "text-gray-700"
                            }`}
                          >
                            {isPositive ? "+" : ""}
                            {formatQty(change, product.unit)}
                          </td>

                          <td className="whitespace-nowrap px-5 py-4 text-gray-600 tabular-nums">
                            {movement.stockBefore !== null &&
                            movement.stockAfter !== null
                              ? `${formatQty(movement.stockBefore, product.unit)} → ${formatQty(movement.stockAfter, product.unit)}`
                              : "—"}
                          </td>

                          <td className="max-w-xs px-5 py-4">
                            <p className="font-medium text-gray-700">
                              {movement.reason
                                ? reasonLabels[movement.reason]
                                : "—"}
                            </p>
                            {movement.note && (
                              <p className="mt-1 break-words text-xs text-gray-600">
                                {movement.note}
                              </p>
                            )}
                            {movement.type === "MANUAL_OUT" && <p className="mt-1 text-xs text-gray-600">Maliyet etkisi: {movement.valueChange === null ? "Değerleme bilinmiyor" : formatMoney(movement.valueChange)}{movement.unitCost !== null && ` · Birim: ${formatMoney(movement.unitCost)}`}</p>}
                          </td>

                          <td className="whitespace-nowrap px-5 py-4 text-gray-600">
                            {movement.user?.name ?? "Sistem"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* MOBILE MOVEMENT LIST */}
              <div className="divide-y divide-gray-100 md:hidden">
                {movements.map((movement) => {
                  const change = Number(movement.quantityChange);
                  const isPositive = change > 0;
                  const isNegative = change < 0;

                  return (
                    <div key={movement.id} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold">
                            {movementTypeLabels[movement.type] ??
                              movement.type}
                          </p>
                          <p className="mt-1 text-xs text-gray-600">
                            {movementDate(movement.createdAt)}
                          </p>
                        </div>

                        <span
                          className={`whitespace-nowrap text-sm font-bold tabular-nums ${
                            isPositive
                              ? "text-emerald-700"
                              : isNegative
                                ? "text-red-700"
                                : "text-gray-700"
                          }`}
                        >
                          {isPositive ? "+" : ""}
                          {formatQty(change, product.unit)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-gray-50 p-3 text-xs">
                        <span className="text-gray-600">
                          Önceki → Sonraki stok
                        </span>

                        <span className="font-semibold tabular-nums text-gray-800">
                          {movement.stockBefore !== null &&
                          movement.stockAfter !== null
                            ? `${formatQty(movement.stockBefore, product.unit)} → ${formatQty(movement.stockAfter, product.unit)}`
                            : "—"}
                        </span>
                      </div>

                      <div className="flex flex-wrap justify-between gap-2 text-xs">
                        <span className="text-gray-600">
                          {movement.reason
                            ? reasonLabels[movement.reason]
                            : "Neden belirtilmemiş"}
                        </span>

                        <span className="text-gray-600">
                          {movement.user?.name ?? "Sistem"}
                        </span>
                      </div>

                      {movement.note && (
                        <p className="rounded-lg border border-gray-100 p-3 text-xs leading-5 text-gray-600">
                          {movement.note}
                        </p>
                      )}
                      {movement.type === "MANUAL_OUT" && <p className="text-xs text-gray-600">Maliyet etkisi: {movement.valueChange === null ? "Değerleme bilinmiyor" : formatMoney(movement.valueChange)}{movement.unitCost !== null && ` · Birim: ${formatMoney(movement.unitCost)}`}</p>}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* INFORMATION */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 text-xs leading-6 text-gray-600">
          <p>
            <strong className="text-gray-700">Stok güvenliği:</strong>{" "}
            Her hareket kullanıcı, önceki stok ve sonraki stok bilgileriyle
            kaydedilir. Satış, satın alma, iade ve manuel işlemler ayrı hareket
            türleri olarak tutulur. Stok sıfırın altına düşürülemez.
          </p>

          <p className="mt-2">
            <strong className="text-gray-700">Maliyet bilgisi:</strong>{" "}
            Tahmini stok maliyeti mevcut alış fiyatı üzerinden hesaplanır.
            Geçmiş alış fiyatlarını ve muhasebe değerlemesini temsil etmez.
          </p>
        </div>
      </div>
    </main>
  );
}
