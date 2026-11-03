
import Link from "next/link";
import { getServerSession } from "next-auth";
import {
  ArrowLeft,
  Barcode,
  Boxes,
  Save,
} from "lucide-react";
import { notFound, redirect } from "next/navigation";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import LogoutButton from "@/components/logout-button";
import { updateProduct } from "./actions";

export const dynamic = "force-dynamic";

type EditProductPageProps = {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<{
    error?: string | string[];
  }>;
};

function getError(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const errorMessages: Record<string, string> = {
  validation: "Bilgileri kontrol et. Fiyat, KDV, birim veya minimum stok değeri geçersiz.",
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

export default async function EditProductPage({
  params,
  searchParams,
}: EditProductPageProps) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id || !session.user.storeId) {
    redirect("/login");
  }

  const [{ id: productId }, query] = await Promise.all([
    params,
    searchParams,
  ]);

  const product = await prisma.product.findFirst({
    where: {
      id: productId,
      storeId: session.user.storeId,
    },
    include: {
      category: {
        select: {
          id: true,
          name: true,
        },
      },
      barcodes: {
        orderBy: [
          { createdAt: "asc" },
          { id: "asc" },
        ],
        select: {
          barcode: true,
        },
      },
    },
  });

  if (!product) {
    notFound();
  }

  const categories = await prisma.category.findMany({
    where: {
      storeId: session.user.storeId,
    },
    select: {
      id: true,
      name: true,
    },
    orderBy: {
      name: "asc",
    },
  });

  const error = getError(query.error);

  return (
    <main className="min-h-screen bg-[#f7f8fa] text-[#202923]">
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
            <h1 className="text-lg font-bold">Ürün düzenle</h1>
            <p className="text-xs text-gray-500">
              Ürün bilgilerini güncelle
            </p>
          </div>
        </div>

        <LogoutButton />
      </header>

      <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-8">
        <section>
          <div className="flex items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
              <Boxes size={25} />
            </span>

            <div>
              <h2 className="text-2xl font-bold">
                {product.name}
              </h2>
              <p className="mt-1 text-sm text-gray-500">
                Ürün bilgilerini düzenle. Mevcut stok miktarı değişmez.
              </p>
            </div>
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            {errorMessages[error] ?? "Bir hata oluştu."}
          </div>
        )}

        <form
          action={updateProduct.bind(null, product.id)}
          className="space-y-6"
        >
          <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
            <div>
              <h3 className="font-semibold">Genel bilgiler</h3>
              <p className="mt-1 text-sm text-gray-500">
                Ürün adı, barkod, kategori ve ölçü birimi.
              </p>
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
                className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
              />
            </div>

            <div className="space-y-2">
              <label
                htmlFor="barcode"
                className="flex items-center gap-2 text-sm font-medium"
              >
                <Barcode size={17} />
                Barkod
              </label>
              <input
                id="barcode"
                name="barcode"
                type="text"
                maxLength={100}
                minLength={3}
                defaultValue={product.barcodes[0]?.barcode ?? ""}
                autoComplete="off"
                placeholder="Ürün barkodu (isteğe bağlı)"
                className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
              />
              <p className="text-xs leading-5 text-gray-500">
                Barkod alanını boş bırakırsan birincil barkod kaldırılır.
                Diğer barkod kayıtları korunur.
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="categoryId"
                className="text-sm font-medium"
              >
                Kategori
              </label>
              <select
                id="categoryId"
                name="categoryId"
                defaultValue={product.categoryId ?? ""}
                className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none focus:border-emerald-600"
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
              <label
                htmlFor="unit"
                className="text-sm font-medium"
              >
                Ürün ölçü birimi *
              </label>
              <select
                id="unit"
                name="unit"
                required
                defaultValue={product.unit}
                className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
              >
                {Object.entries(unitLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-gray-500">
                Ürünün stok ve satış miktarlarında kullanılacak birimi seç.
              </p>
            </div>
          </section>

          <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
            <div>
              <h3 className="font-semibold">Fiyatlandırma</h3>
              <p className="mt-1 text-sm text-gray-500">
                Alış, satış ve KDV bilgileri.
              </p>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <label
                  htmlFor="purchasePrice"
                  className="text-sm font-medium"
                >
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
                  defaultValue={product.purchasePrice.toString()}
                  inputMode="decimal"
                  className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="salePrice"
                  className="text-sm font-medium"
                >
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
                  defaultValue={product.salePrice.toString()}
                  inputMode="decimal"
                  className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="space-y-2 sm:col-span-2">
                <label
                  htmlFor="vatRate"
                  className="text-sm font-medium"
                >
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
                  defaultValue={product.vatRate.toString()}
                  inputMode="decimal"
                  className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
            <div>
              <h3 className="font-semibold">Stok uyarısı</h3>
              <p className="mt-1 text-sm text-gray-500">
                Yalnızca minimum stok seviyesini değiştirebilirsin.
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="minStock"
                className="text-sm font-medium"
              >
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
                defaultValue={product.minStock.toString()}
                inputMode="decimal"
                className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <p className="text-sm text-emerald-800">
              Mevcut envanter miktarı ve stok hareketleri bu formdan değiştirilmez.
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
              Değişiklikleri kaydet
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
