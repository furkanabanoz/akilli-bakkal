import Link from "next/link";
import {
  ArrowLeft,
  Barcode,
  Boxes,
  Save,
  Package,
  Tags,
  AlertTriangle,
  Info,
  CheckCircle2,
} from "lucide-react";
import { notFound } from "next/navigation";

import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import ProductPriceFields from "@/components/product-price-fields";
import { updateProduct } from "./actions";

export const dynamic = "force-dynamic";

type EditProductPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string | string[] }>;
};

function getError(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const errorMessages: Record<string, string> = {
  activation: "Ürünü satışa açmadan önce KDV oranını doğrulamalısın.",
  package: "Ambalaj tanımı bulunan ürünün temel birimi değiştirilemez. Ambalaj barkodlarını ayrı ekrandan yönetin; toplam barkod sınırı 20'dir.",
  validation: "Bilgileri kontrol et. Girdiğin değerlerden biri geçersiz.",
  category: "Seçilen kategori bulunamadı veya bu mağazaya ait değil.",
  barcode: "Bu barkod mağazanda başka bir üründe kayıtlı veya geçersiz.",
  save: "Ürün güncellenemedi. Lütfen tekrar dene.",
};

const unitLabels: Record<string, string> = {
  PIECE: "Adet",
  KG: "Kilogram (kg)",
  GRAM: "Gram (g)",
  LITER: "Litre (L)",
  METER: "Metre (m)",
};

const inputClass =
  "w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100";

export default async function EditProductPage({
  params,
  searchParams,
}: EditProductPageProps) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/products");

  const [{ id: productId }, query] = await Promise.all([
    params,
    searchParams,
  ]);

  const product = await prisma.product.findFirst({
    where: {
      id: productId,
      storeId: user.storeId,
    },
    include: {
      category: {
        select: {
          id: true,
          name: true,
        },
      },
      barcodes: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { barcode: true, package: { select: { id: true } } },
      },
    },
  });

  if (!product) notFound();
  const priceHistory = await prisma.auditEvent.findMany({
    where: { storeId: user.storeId, action: `PRODUCT_PRICE:${product.id}` },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, details: true, createdAt: true, actor: { select: { name: true } } },
    take: 20,
  });

  const categories = await prisma.category.findMany({
    where: { storeId: user.storeId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  const error = getError(query.error);

  return (
    <main data-ui-page="products" className="min-h-screen bg-background text-foreground">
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
            <h1 className="text-lg font-bold">Ürün düzenle</h1>
            <p className="text-xs text-gray-500">
              Ürün bilgilerini ve fiyatlandırmayı yönet
            </p>
          </div>
        </div>

        <nav aria-label="Ürün düzenleme bölümleri" className="flex flex-wrap gap-x-4 text-sm">
          <a className="inline-flex min-h-11 items-center hover:underline" href="#identity">Genel bilgiler</a>
          <a className="inline-flex min-h-11 items-center hover:underline" href="#stock">Stok uyarısı</a>
        </nav>
      </header>

      <div className="mx-auto max-w-5xl space-y-6 p-4 pb-12 sm:p-8">
        <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="flex flex-col justify-between gap-5 p-5 sm:flex-row sm:items-center sm:p-7">
            <div className="flex min-w-0 items-center gap-4">
              <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                <Package size={28} />
              </span>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="break-words text-2xl font-bold">
                    {product.name}
                  </h2>
                  <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                    Düzenleme modu
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-gray-500">
                  <span className="inline-flex items-center gap-1.5">
                    <Tags size={15} />
                    {product.category?.name ?? "Kategorisiz"}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Boxes size={15} />
                    {unitLabels[product.unit] ?? product.unit}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Barcode size={15} />
                    {product.barcodes.length} barkod
                  </span>
                </div>
              </div>
            </div>

            <Link
              href={`/products/${product.id}`}
              className="inline-flex shrink-0 items-center justify-center rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
            >
              Profili görüntüle
            </Link>
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            <AlertTriangle size={19} className="mt-0.5 shrink-0" />
            <p>{errorMessages[error] ?? "Bir hata oluştu."}</p>
          </div>
        )}

        <form action={updateProduct.bind(null, product.id)} className="space-y-6">
          <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7">
            <div className="flex items-start gap-3">
              <span className="rounded-xl bg-blue-50 p-2.5 text-blue-700">
                <Package size={20} />
              </span>
              <div>
                <h2 id="identity" className="scroll-mt-24 font-semibold">Genel bilgiler</h2>
                <p className="mt-1 text-sm text-gray-500">
                  Ürün adı, barkod, kategori ve ölçü birimini düzenle.
                </p>
              </div>
            </div>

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
                defaultValue={product.name}
                autoComplete="off"
                className={inputClass}
                placeholder="Örn. Tam yağlı süt"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="barcodes" className="flex items-center gap-2 text-sm font-medium">
                <Barcode size={17} />
                Barkod numaraları
              </label>
              <textarea
                id="barcodes"
                name="barcodes"
                rows={4}
                maxLength={2000}
                defaultValue={product.barcodes.filter(item => !item.package).map((item) => item.barcode).join("\n")}
                autoComplete="off"
                placeholder={"Her satıra bir barkod yaz.\nÖrn. 8690000000000"}
                className={`${inputClass} resize-y`}
              />
              <p className="text-xs leading-5 text-gray-500">
                En fazla 20 barkod. Satır sonu, virgül veya noktalı virgül ayraç olarak kullanılabilir.
                {product.barcodes.some(item => item.package) && <> Ambalaj barkodları bu listeden ayrıdır ve burada silinmez. <Link href={`/products/${product.id}/packages`} className="underline">Ambalajları yönet</Link>.</>}
              </p>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="categoryId" className="text-sm font-medium">
                  Ürün kategorisi
                </label>
                <select
                  id="categoryId"
                  name="categoryId"
                  defaultValue={product.categoryId ?? ""}
                  className={inputClass}
                >
                  <option value="">Kategorisiz</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label htmlFor="unit" className="text-sm font-medium">
                  Ölçü birimi *
                </label>
                <select
                  id="unit"
                  name="unit"
                  required
                  defaultValue={product.unit}
                  className={inputClass}
                >
                  {Object.entries(unitLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <details className="rounded border p-4">
            <summary>Son fiyat değişiklikleri</summary>
            {!priceHistory.length && <p className="mt-2 text-sm">Henüz kayıtlı fiyat değişikliği yok.</p>}
            <ul className="mt-2 space-y-2 text-sm">{priceHistory.map(entry => {
              let details;
              try { details = JSON.parse(entry.details ?? "{}"); } catch { details = {}; }
              const label = (key: string) => typeof details?.[key] === "string" ? details[key] : "—";
              return <li key={entry.id} className="rounded border p-2">
                <p>{entry.createdAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })} · {entry.actor.name} · {label("reason")}</p>
                <p>Alış: {label("previousPurchase")} → {label("nextPurchase")} TL · Satış: {label("previousSale")} → {label("nextSale")} TL · Ortalama stok maliyeti: {label("averageCost")}</p>
              </li>;
            })}</ul>
          </details>
          <label className="block text-sm">Fiyat değişikliği nedeni <input name="priceChangeReason" maxLength={300} className={inputClass} /></label>
          <ProductPriceFields
            purchasePrice={product.purchasePrice.toString()}
            salePrice={product.salePrice.toString()}
            vatRate={product.vatRate.toString()}
          />

          {!product.active && (
            <section className="space-y-4 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
              <h2 className="font-semibold">Ürün satışa kapalı</h2>

              <p className="text-sm">
                Satış fiyatını ve KDV oranını kontrol et.
                Eksik bilgilerle aktarılan ürünlerde sıfır değerleri
                geçici olabilir.
              </p>

              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" name="confirmVat" className="mt-1" />
                Girilen KDV oranının bu ürün için doğru olduğunu onaylıyorum.
              </label>

              <label className="flex items-start gap-3 text-sm font-semibold">
                <input type="checkbox" name="activateProduct" className="mt-1" />
                Kaydederken ürünü satışa aç.
              </label>
            </section>
          )}

          <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7">
            <div className="flex items-start gap-3">
              <span className="rounded-xl bg-amber-50 p-2.5 text-amber-700">
                <AlertTriangle size={20} />
              </span>
              <div>
                <h2 id="stock" className="scroll-mt-24 font-semibold">Stok uyarı seviyesi</h2>
                <p className="mt-1 text-sm text-gray-500">
                  Stok bu miktara düştüğünde sistem düşük stok uyarısı verebilir.
                </p>
              </div>
            </div>

            <div className="max-w-md space-y-2">
              <label htmlFor="minStock" className="text-sm font-medium">
                Minimum stok miktarı *
              </label>
              <input
                id="minStock"
                name="minStock"
                type="number"
                required
                min="0"
                max="999999999.999"
                step="0.001"
                defaultValue={product.minStock.toString()}
                inputMode="decimal"
                className={inputClass}
              />
              <p className="text-xs text-gray-500">
                Ölçü birimi: {unitLabels[product.unit] ?? product.unit}
              </p>
            </div>

            <div className="flex items-start gap-2 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
              <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
              <p>
                Bu sayfadan mevcut stok miktarı değiştirilmez. Stok giriş ve çıkış işlemleri stok yönetimi bölümünden yapılır.
              </p>
            </div>
          </section>

          <section className="flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-800">
            <Info size={19} className="mt-0.5 shrink-0" />
            <p>
              Değişikliklerini kaydettiğinde ürün bilgileri ve barkodları güncellenir. Barkod alanındaki liste, ürünün mevcut barkodlarının tamamının yerine geçer.
            </p>
          </section>

          <div className="sticky bottom-3 z-10 flex flex-col-reverse gap-3 rounded-2xl border border-gray-200 bg-white/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:justify-end sm:p-4">
            <Link
              href={`/products/${product.id}`}
              className="rounded-xl border border-gray-200 bg-white px-5 py-3 text-center text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
            >
              Vazgeç
            </Link>

            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2"
            >
              <Save size={18} />
              Değişiklikleri kaydet
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
