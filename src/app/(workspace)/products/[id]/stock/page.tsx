import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, PackageMinus, PackagePlus } from "lucide-react";

import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import LogoutButton from "@/components/logout-button";
import { formatQty, unitShort } from "@/lib/product-labels";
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
    where: { id, storeId: user.storeId },
    select: {
      id: true,
      name: true,
      unit: true,
      active: true,
      inventory: { select: { quantity: true } },
    },
  });

  if (!product) notFound();

  const stock = Number(product.inventory?.quantity ?? 0);
  const short = unitShort[product.unit];
  const isPiece = product.unit === "PIECE";

  const errorText = query.error
    ? (stockErrorMessages[query.error as StockErrorCode] ??
      "İşlem kaydedilemedi. Lütfen tekrar dene.")
    : null;

  const inputClass =
    "w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100";

  return (
    <main className="min-h-screen bg-[#f7f8fa] text-[#202923]">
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
            <h1 className="text-lg font-bold">Stok işlemleri</h1>
            <p className="text-xs text-gray-500">{product.name}</p>
          </div>
        </div>
        <LogoutButton />
      </header>

      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
        <section className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
          <p className="text-sm text-gray-500">Mevcut stok</p>
          <p className="mt-1 text-4xl font-bold tabular-nums">
            {formatQty(stock, product.unit)}
          </p>
          {!product.active && (
            <p className="mt-2 text-xs text-amber-700">
              Bu ürün pasif. Stok işlemi yapılabilir ama satışta görünmez.
            </p>
          )}
        </section>

        {query.success && query.before && query.after && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            {query.success === "in"
              ? "Stok eklendi"
              : query.success === "out"
                ? "Stok çıkarıldı"
                : "Stok sayımı kaydedildi"}
            :{" "}
            <strong>
              {formatQty(query.before)} → {formatQty(query.after)} {short}
            </strong>
          </div>
        )}

        {errorText && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            {query.form === "out"
              ? "Stok çıkışı yapılamadı. "
              : query.form === "count"
                ? "Stok sayımı kaydedilemedi. "
                : "Stok girişi yapılamadı. "}
            {errorText}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          {/* GİRİŞ */}
          <form
            action={addStockAction.bind(null, product.id)}
            className="space-y-5 rounded-2xl border border-emerald-200 bg-white p-5 sm:p-7"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <PackagePlus size={22} />
              </span>
              <div>
                <h2 className="font-semibold">Stok ekle</h2>
                <p className="text-xs text-gray-500">
                  Yeni gelen ürünü stoğa işle.
                </p>
              </div>

            </div>

            <div className="space-y-2">
              <label htmlFor="in-quantity" className="text-sm font-medium">
                Eklenecek miktar ({short}) *
              </label>
              <input
                id="in-quantity"
                name="quantity"
                type="text"
                inputMode={isPiece ? "numeric" : "decimal"}
                required
                autoComplete="off"
                placeholder={isPiece ? "Örn. 24" : "Örn. 2,5"}
                className={inputClass}
              />
              <p className="text-xs text-gray-500">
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
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800"
            >
              <PackagePlus size={18} />
              Stoğa ekle
            </button>
          </form>

          {/* ÇIKIŞ */}
          <form
            action={removeStockAction.bind(null, product.id)}
            className="space-y-5 rounded-2xl border border-red-200 bg-white p-5 sm:p-7"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-red-50 text-red-700">
                <PackageMinus size={22} />
              </span>
              <div>
                <h2 className="font-semibold">Stok çıkar</h2>
                <p className="text-xs text-gray-500">
                  Satış dışı çıkışlar (hasar, fire, SKT vb.).
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="out-quantity" className="text-sm font-medium">
                Çıkarılacak miktar ({short}) *
              </label>
              <input
                id="out-quantity"
                name="quantity"
                type="text"
                inputMode={isPiece ? "numeric" : "decimal"}
                required
                autoComplete="off"
                placeholder={isPiece ? "Örn. 3" : "Örn. 0,5"}
                className={inputClass}
              />
              <p className="text-xs text-gray-500">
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
                id="out-note"
                name="note"
                type="text"
                maxLength={300}
                autoComplete="off"
                placeholder="“Diğer” seçersen açıklama zorunlu"
                className={inputClass}
              />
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

        <form
          action={setStockCountAction.bind(null, product.id)}
          className="space-y-4 rounded-2xl border border-blue-200 bg-white p-5 sm:p-7"
        >
          <div>
            <h2 className="font-semibold">Stok sayımı</h2>
            <p className="mt-1 text-xs text-gray-500">
              Sayılan toplam miktarı girin. Sayım sırasında stok değişirse
              işlem güvenlik için reddedilir.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
            <div className="space-y-2">
              <label htmlFor="count-quantity" className="text-sm font-medium">
                Sayılan miktar ({short}) *
              </label>
              <input
                id="count-quantity"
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
              className="rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-800"
            >
              Sayımı kaydet
            </button>
          </div>
        </form>

        <p className="text-xs leading-5 text-gray-500">
          Her işlem hareket geçmişine kullanıcı, önceki ve sonraki stokla
          kaydedilir. Satıştan düşen stok ile manuel çıkışlar ayrı türlerle
          tutulur. Stok sıfırın altına düşürülemez.
        </p>
      </div>
    </main>
  );
}