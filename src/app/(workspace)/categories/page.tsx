import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  FolderOpen,
  Layers3,
  Package,
  Plus,
  Search,
  Tag,
  Trash2,
  Pencil,
  Boxes,
  Info,
} from "lucide-react";

import { createCategory, deleteCategory, updateCategory } from "./actions";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import LogoutButton from "@/components/logout-button";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    created?: string | string[];
    updated?: string | string[];
    deleted?: string | string[];
    error?: string | string[];
    q?: string | string[];
  }>;
};

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

const errorMessages: Record<string, string> = {
  duplicate: "Bu isimde bir kategori zaten mevcut.",
  validation: "Kategori adı 2 ile 80 karakter arasında olmalıdır.",
  inuse: "Bu kategoriye bağlı ürünler var. Önce ürünlerin kategorisini değiştir.",
  notfound: "Kategori bulunamadı.",
};

export default async function CategoriesPage({ searchParams }: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/categories");

  const [params, categories, uncategorizedCount, totalProducts] =
    await Promise.all([
      searchParams,
      prisma.category.findMany({
        where: { storeId: user.storeId },
        select: {
          id: true,
          name: true,
          _count: { select: { products: true } },
        },
        orderBy: { name: "asc" },
      }),
      prisma.product.count({
        where: {
          storeId: user.storeId,
          categoryId: null,
        },
      }),
      prisma.product.count({
        where: { storeId: user.storeId },
      }),
    ]);

  const query = firstParam(params.q).trim();
  const error = firstParam(params.error);

  const filteredCategories = query
    ? categories.filter((category) =>
        category.name.toLocaleLowerCase("tr-TR").includes(
          query.toLocaleLowerCase("tr-TR"),
        ),
      )
    : categories;

  const totalCategories = categories.length;
  const categorizedProducts = categories.reduce(
    (total, category) => total + category._count.products,
    0,
  );

  const notice = firstParam(params.created)
    ? "Yeni kategori başarıyla oluşturuldu."
    : firstParam(params.updated)
      ? "Kategori bilgileri başarıyla güncellendi."
      : firstParam(params.deleted)
        ? "Boş kategori başarıyla silindi."
        : "";

  return (
    <main className="min-h-screen bg-[#f7f8fa] text-[#202923]">
      {/* HEADER */}
      <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-4 border-b border-gray-200 bg-white px-4 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <Link
            href="/products"
            aria-label="Ürünlere dön"
            className="rounded-xl border border-gray-200 p-2 text-gray-600 transition hover:bg-gray-50"
          >
            <ArrowLeft size={19} />
          </Link>

          <div>
            <h1 className="text-lg font-bold">Kategori yönetimi</h1>
            <p className="text-xs text-gray-500">
              Ürün gruplarını düzenle ve yönet
            </p>
          </div>
        </div>

        <LogoutButton />
      </header>

      <div className="mx-auto max-w-7xl space-y-7 p-4 sm:p-8">
        {/* PAGE INTRO */}
        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-emerald-700">
              <Layers3 size={17} />
              Ürün yönetimi
            </div>

            <h2 className="text-3xl font-bold tracking-tight text-gray-950">
              Kategoriler
            </h2>

            <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-500">
              Mağazandaki ürünleri kategorilere ayır. Kategori isimlerini
              düzenle ve ürün gruplarını kolayca takip et.
            </p>
          </div>

          <span className="inline-flex w-fit items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800">
            <FolderOpen size={17} />
            Mağazaya özel kategoriler
          </span>
        </section>

        {/* NOTICES */}
        {notice && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            <CheckCircle2 size={19} className="mt-0.5 shrink-0" />
            <p>{notice}</p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            <AlertCircle size={19} className="mt-0.5 shrink-0" />
            <p>{errorMessages[error] ?? "İşlem tamamlanamadı. Lütfen tekrar dene."}</p>
          </div>
        )}

        {/* STATISTICS */}
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-gray-500">
                Toplam kategori
              </p>
              <span className="rounded-xl bg-blue-50 p-2.5 text-blue-700">
                <Layers3 size={21} />
              </span>
            </div>
            <p className="mt-4 text-3xl font-bold tabular-nums">
              {totalCategories}
            </p>
            <p className="mt-2 text-xs text-gray-400">
              Mağazandaki kategori sayısı
            </p>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-gray-500">
                Kategorili ürün
              </p>
              <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
                <Package size={21} />
              </span>
            </div>
            <p className="mt-4 text-3xl font-bold tabular-nums">
              {categorizedProducts}
            </p>
            <p className="mt-2 text-xs text-gray-400">
              Bir kategoriye atanmış ürünler
            </p>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-gray-500">
                Kategorisiz ürün
              </p>
              <span className="rounded-xl bg-amber-50 p-2.5 text-amber-700">
                <Boxes size={21} />
              </span>
            </div>
            <p className="mt-4 text-3xl font-bold tabular-nums">
              {uncategorizedCount}
            </p>
            <p className="mt-2 text-xs text-gray-400">
              Henüz kategori atanmamış
            </p>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-gray-500">
                Toplam ürün
              </p>
              <span className="rounded-xl bg-purple-50 p-2.5 text-purple-700">
                <Tag size={21} />
              </span>
            </div>
            <p className="mt-4 text-3xl font-bold tabular-nums">
              {totalProducts}
            </p>
            <p className="mt-2 text-xs text-gray-400">
              Mağazadaki bütün ürünler
            </p>
          </div>
        </section>

        {/* CREATE CATEGORY */}
        <section
          id="kategori-ekle"
          className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7"
        >
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
              <Plus size={21} />
            </span>
            <div>
              <h3 className="font-semibold text-gray-900">
                Yeni kategori oluştur
              </h3>
              <p className="mt-1 text-sm text-gray-500">
                Ürünlerini gruplandırmak için yeni bir kategori ekle.
              </p>
            </div>
          </div>

          <form
            action={createCategory}
            className="mt-5 flex flex-col gap-3 sm:flex-row"
          >
            <label htmlFor="new-category-name" className="sr-only">
              Yeni kategori adı
            </label>
            <input
              id="new-category-name"
              name="name"
              type="text"
              required
              minLength={2}
              maxLength={80}
              placeholder="Örn. İçecekler, Süt Ürünleri, Temizlik..."
              className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-gray-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2"
            >
              <Plus size={18} />
              Kategori ekle
            </button>
          </form>

          <p className="mt-3 text-xs text-gray-400">
            Kategori adı 2-80 karakter arasında olmalıdır.
          </p>
        </section>

        {/* CATEGORY LIST */}
        <section className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <h3 className="text-lg font-bold text-gray-900">
                Mağaza kategorileri
              </h3>
              <p className="mt-1 text-sm text-gray-500">
                Kategorilerini görüntüle, ara ve düzenle.
              </p>
            </div>

            <span className="w-fit rounded-full bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-600">
              {filteredCategories.length} / {totalCategories} kategori
            </span>
          </div>

          {/* SEARCH */}
          <form
            action="/categories"
            method="GET"
            className="flex flex-col gap-2 sm:flex-row"
          >
            <div className="relative min-w-0 flex-1">
              <Search
                size={18}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="search"
                name="q"
                defaultValue={query}
                placeholder="Kategori adına göre ara..."
                className="w-full rounded-xl border border-gray-200 bg-white py-3 pl-10 pr-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
              />
            </div>

            <button
              type="submit"
              className="rounded-xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
            >
              Ara
            </button>

            {query && (
              <Link
                href="/categories"
                className="rounded-xl border border-gray-200 bg-white px-5 py-3 text-center text-sm font-semibold text-gray-600 transition hover:bg-gray-50"
              >
                Temizle
              </Link>
            )}
          </form>

          {/* EMPTY STATES */}
          {filteredCategories.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-5 py-14 text-center">
              <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-gray-100 text-gray-400">
                {query ? <Search size={25} /> : <FolderOpen size={25} />}
              </span>

              <h4 className="mt-4 font-semibold text-gray-800">
                {query
                  ? "Aramana uygun kategori bulunamadı."
                  : "Henüz kategori oluşturulmamış."}
              </h4>

              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-gray-500">
                {query
                  ? "Farklı bir kategori adı deneyebilir veya aramayı temizleyebilirsin."
                  : "İlk kategorini oluşturarak ürünlerini daha düzenli yönetmeye başlayabilirsin."}
              </p>

              {query ? (
                <Link
                  href="/categories"
                  className="mt-5 inline-flex rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800"
                >
                  Aramayı temizle
                </Link>
              ) : (
                <Link
                  href="#kategori-ekle"
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  <Plus size={17} />
                  İlk kategorini oluştur
                </Link>
              )}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredCategories.map((category) => {
                const productCount = category._count.products;
                const isEmpty = productCount === 0;

                return (
                  <article
                    key={category.id}
                    className="group rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-emerald-200 hover:shadow-md sm:p-6"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 transition group-hover:bg-emerald-100">
                        <FolderOpen size={24} />
                      </span>

                      <span
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                          isEmpty
                            ? "bg-gray-100 text-gray-600"
                            : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {isEmpty ? "Boş kategori" : "Kullanımda"}
                      </span>
                    </div>

                    <div className="mt-5">
                      <h4 className="break-words text-lg font-bold text-gray-900">
                        {category.name}
                      </h4>

                      <div className="mt-2 flex items-center gap-2 text-sm text-gray-500">
                        <Package size={16} />
                        <span className="font-semibold tabular-nums text-gray-700">
                          {productCount}
                        </span>
                        {productCount === 1 ? "ürün" : "ürün"}
                      </div>
                    </div>

                    <div className="my-5 border-t border-gray-100" />

                    <form
                      action={updateCategory}
                      className="space-y-3"
                    >
                      <input
                        type="hidden"
                        name="categoryId"
                        value={category.id}
                      />

                      <label
                        htmlFor={`category-${category.id}`}
                        className="text-xs font-semibold text-gray-600"
                      >
                        Kategori adını düzenle
                      </label>

                      <input
                        id={`category-${category.id}`}
                        name="name"
                        type="text"
                        required
                        minLength={2}
                        maxLength={80}
                        defaultValue={category.name}
                        className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                      />

                      <button
                        type="submit"
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                      >
                        <Pencil size={16} />
                        Değişiklikleri kaydet
                      </button>
                    </form>

                    {isEmpty ? (
                      <form action={deleteCategory} className="mt-2">
                        <input
                          type="hidden"
                          name="categoryId"
                          value={category.id}
                        />
                        <button
                          type="submit"
                          className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-red-600 transition hover:bg-red-50"
                        >
                          <Trash2 size={16} />
                          Kategoriyi sil
                        </button>
                      </form>
                    ) : (
                      <div className="mt-3 flex items-start gap-2 rounded-lg bg-gray-50 p-3 text-xs leading-5 text-gray-500">
                        <Info size={15} className="mt-0.5 shrink-0" />
                        Ürün bağlı olduğu için bu kategori silinemez.
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* FOOTER INFO */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 text-xs leading-6 text-gray-500">
          <p>
            <strong className="text-gray-700">Kategori güvenliği:</strong>{" "}
            Ürünlere bağlı kategoriler yanlışlıkla silinmesin diye koruma
            altındadır. Bir kategoriyi silmek istiyorsan önce o kategoriye
            bağlı ürünleri başka bir kategoriye taşımalısın.
          </p>
        </div>
      </div>
    </main>
  );
}
