import Link from "next/link";
import {
  ArrowLeft,
  Boxes,
  Save,
  Ruler,
} from "lucide-react";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { createProduct } from "./actions";
import ProductIdentityFields from "./identity-fields";

export const dynamic = "force-dynamic";

type NewProductPageProps = {
  searchParams: Promise<{
    error?: string | string[];
    name?: string | string[];
    category?: string | string[];
  }>;
};

function getError(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const errorMessages: Record<string, string> = {
  initialStock: "Muhasebe aktifken yeni ürün sıfır stokla oluşturulmalıdır. Stok girişini alış faturası üzerinden yapın.",
  accountingTransition: "Muhasebe geçişi sırasında yeni ürün kaydı geçici olarak durduruldu.",
  validation: "Bilgileri kontrol et. Fiyat, stok veya ürün adı geçersiz.",
  category: "Seçilen kategori bulunamadı.",
  barcode: "Bu barkod mağazanda zaten kayıtlı veya geçersiz.",
  duplicate:
    "Bu isimde bir ürün zaten var. Ürün adının altındaki onay kutusunu işaretlersen yine de oluşturabilirsin.",
  save: "Ürün kaydedilemedi. Lütfen tekrar dene.",
};

export default async function NewProductPage({
  searchParams,
}: NewProductPageProps) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/products/new");

  const params = await searchParams;
  const error = getError(params.error);
  const initialName = (getError(params.name) ?? "").slice(0, 150);

  const categories = await prisma.category.findMany({
    where: {
      storeId: user.storeId,
    },
    select: {
      id: true,
      name: true,
    },
    orderBy: {
      name: "asc",
    },
  });

  const initialCategory = categories.find(c => c.id === getError(params.category))?.id ?? "";

  return (
    <main data-ui-page="products" className="min-h-screen bg-background text-foreground">
      <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-4 border-b border-gray-200 bg-white px-4 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <Link
            href="/products"
            aria-label="Ürün listesine dön"
            className="rounded-xl border border-gray-200 p-2 text-gray-600 transition hover:bg-gray-50"
          >
            <ArrowLeft size={19} />
          </Link>

          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Yeni ürün</h1>
            <p className="text-xs text-gray-500">
              Ürün bilgilerini ve başlangıç stoğunu gir
            </p>
          </div>
        </div>

        <nav aria-label="Ürün formu bölümleri" className="flex flex-wrap gap-x-4 text-sm">
          <a className="inline-flex min-h-11 items-center hover:underline" href="#identity">Genel bilgiler</a>
          <a className="inline-flex min-h-11 items-center hover:underline" href="#pricing">Fiyatlandırma</a>
          <a className="inline-flex min-h-11 items-center hover:underline" href="#stock">Stok</a>
        </nav>
      </header>

      <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-8">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            {errorMessages[error] ?? "Bir hata oluştu."}
          </div>
        )}

        <form action={createProduct} className="space-y-6">
          <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
            <div>
              <h2 id="identity" className="scroll-mt-24 font-semibold">Genel bilgiler</h2>
              <p className="mt-1 text-sm text-gray-500">
                Ürünün adını, barkodunu, kategorisini ve satış birimini belirle.
              </p>
            </div>

            <ProductIdentityFields initialName={initialName} />

            <div className="space-y-2">
              <label htmlFor="categoryId" className="text-sm font-medium">
                Kategori
              </label>
              <select
                id="categoryId"
                name="categoryId"
                defaultValue={initialCategory}
                className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-600"
              >
                <option value="">Kategorisiz</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
              {categories.length === 0 && (
                <p className="text-xs text-amber-700">
                  Henüz kategorin yok. Ürünü kategorisiz kaydedebilirsin.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <label htmlFor="unit" className="flex items-center gap-2 text-sm font-medium">
                <Ruler size={17} />
                Ürün satış birimi *
              </label>
              <select
                id="unit"
                name="unit"
                defaultValue="PIECE"
                required
                className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-600"
              >
                <option value="PIECE">Adet</option>
                <option value="KG">Kilogram (kg)</option>
                <option value="GRAM">Gram (g)</option>
                <option value="LITER">Litre (L)</option>
                <option value="METER">Metre (m)</option>
              </select>
              <p className="text-xs leading-5 text-gray-500">
                Örneğin peynir için kilogram, yumurta için adet seçebilirsin.
              </p>
            </div>
          </section>

          <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
            <div>
              <h2 id="pricing" className="scroll-mt-24 font-semibold">Fiyatlandırma</h2>
              <p className="mt-1 text-sm text-gray-500">
                Fiyatlar seçtiğin ürün birimine göre kaydedilir.
              </p>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="purchasePrice" className="text-sm font-medium">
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
                  defaultValue="0"
                  inputMode="decimal"
                  className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="salePrice" className="text-sm font-medium">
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
                  inputMode="decimal"
                  placeholder="Örn. 249.90"
                  className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="space-y-2 sm:col-span-2">
                <label htmlFor="vatRate" className="text-sm font-medium">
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
                  defaultValue="0"
                  inputMode="decimal"
                  className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          </section>

          <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
            <div className="flex items-center gap-3">
              <Boxes size={22} className="text-emerald-700" />
              <div>
                <h2 id="stock" className="scroll-mt-24 font-semibold">Stok bilgileri</h2>
                <p className="mt-1 text-sm text-gray-500">
                  İlk stok miktarını ve kritik stok seviyesini belirle.
                </p>
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="quantity" className="text-sm font-medium">
                  Başlangıç stok miktarı *
                </label>
                <input
                  id="quantity"
                  name="quantity"
                  type="number"
                  required
                  min="0"
                  max="999999999.999"
                  step="0.001"
                  defaultValue="0"
                  inputMode="decimal"
                  className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="minStock" className="text-sm font-medium">
                  Minimum stok seviyesi *
                </label>
                <input
                  id="minStock"
                  name="minStock"
                  type="number"
                  required
                  min="0"
                  max="999999999.999"
                  step="0.001"
                  defaultValue="5"
                  inputMode="decimal"
                  className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <p className="text-xs leading-5 text-gray-500">
              Stok miktarı seçilen birimle tutulur. Örneğin kilogram ürünlerde
              2.500 değeri 2,5 kg anlamına gelir.
            </p>
          </section>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Link
              href="/products"
              className="rounded-xl border border-gray-200 bg-white px-5 py-3 text-center text-sm font-semibold transition hover:bg-gray-50"
            >
              Vazgeç
            </Link>

            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2"
            >
              <Save size={18} />
              Ürünü kaydet
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
