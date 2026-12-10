import Link from "next/link";
import {
  PackagePlus,
  Package,
  Barcode,
  Search,
  Pencil,
  LayoutGrid,
  Boxes,
  AlertTriangle,
  X,
  ChevronRight,
  ArrowUpRight,
  ArrowLeft,
} from "lucide-react";
import { requireWorkspaceUser } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import LogoutButton from "@/components/logout-button";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    created?: string | string[];
    updated?: string | string[];
    error?: string | string[];
    q?: string | string[];
    category?: string | string[];
    stock?: string | string[];
  }>;
};

function getParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function money(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });
}

function quantity(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    maximumFractionDigits: 3,
  });
}

export default async function ProductsPage({
  searchParams,
}: Props) {
  const user = await requireWorkspaceUser("/products");
  const canViewCosts = user.role !== "CASHIER";

  const params = await searchParams;

  const created = getParam(params.created);
  const updated = getParam(params.updated);
  const error = getParam(params.error);
  const query = getParam(params.q).trim();
  const selectedCategory = getParam(params.category);
  const stockFilter = getParam(params.stock);

  const storeId = user.storeId;

  // Kategorileri getir.
  const categories = await prisma.category.findMany({
    where: { storeId },
    include: {
      _count: {
        select: { products: true },
      },
    },
    orderBy: { name: "asc" },
  });

  // Ürünleri getir.
  const products = await prisma.product.findMany({
    where: {
      storeId,

      ...(query
        ? {
            OR: [
              {
                name: {
                  contains: query,
                  mode: "insensitive",
                },
              },
              {
                barcodes: {
                  some: {
                    barcode: {
                      contains: query,
                    },
                  },
                },
              },
            ],
          }
        : {}),

      ...(selectedCategory
        ? { categoryId: selectedCategory }
        : {}),

      ...(stockFilter === "empty"
        ? {
            inventory: {
              is: {
                quantity: {
                  lte: 0,
                },
              },
            },
          }
        : {}),
    },

    include: {
      category: {
        select: { name: true },
      },
      inventory: {
        select: { quantity: true },
      },
      barcodes: {
        orderBy: [
          { createdAt: "asc" },
          { id: "asc" },
        ],
        select: { barcode: true },
      },
    },

    orderBy: { name: "asc" },
  });

  // Azalan stok filtresi.
  const visibleProducts =
    stockFilter === "low"
      ? products.filter((product) => {
          const stock = Number(
            product.inventory?.quantity ?? 0,
          );

          const minimum = Number(product.minStock);

          return (
            stock > 0 &&
            minimum > 0 &&
            stock <= minimum
          );
        })
      : products;

  // Genel istatistikler.
  const allProducts = await prisma.product.findMany({
    where: { storeId },
    select: {
      active: true,
      minStock: true,
      inventory: {
        select: { quantity: true },
      },
    },
  });

  const activeCount = allProducts.filter(
    (product) => product.active,
  ).length;

  const emptyCount = allProducts.filter(
    (product) =>
      Number(product.inventory?.quantity ?? 0) <= 0,
  ).length;

  const lowCount = allProducts.filter((product) => {
    const stock = Number(
      product.inventory?.quantity ?? 0,
    );

    const minimum = Number(product.minStock);

    return (
      stock > 0 &&
      minimum > 0 &&
      stock <= minimum
    );
  }).length;

  // Filtre bağlantıları.
  const filterUrl = (options: {
    category?: string;
    stock?: string;
  }) => {
    const search = new URLSearchParams();

    if (query) search.set("q", query);

    if (options.category) {
      search.set("category", options.category);
    } else if (
      selectedCategory &&
      options.stock === undefined
    ) {
      search.set("category", selectedCategory);
    }

    const stock = options.stock ?? stockFilter;

    if (stock) search.set("stock", stock);

    const result = search.toString();

    return `/products${result ? `?${result}` : ""}`;
  };

  return (
    <main className="min-h-screen bg-[#f6f8f7] text-gray-900">

      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 bg-white px-4 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
            <Package size={23} />
          </div>

          <div>
            <h1 className="text-xl font-bold">
              Ürün yönetimi
            </h1>
            <p className="text-xs text-gray-500">
              Market ürünlerini ve stoklarını yönet.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <Link
            href="/"
            aria-label="Ana sayfaya dön"
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-semibold text-gray-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
          >
            <ArrowLeft size={18} />
          </Link>

          <Link
            href="/products/new"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800"
          >
            <PackagePlus size={18} />
            Yeni ürün
          </Link>

          <LogoutButton />
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-7 p-4 sm:p-7">

        {/* BİLDİRİMLER */}

        {created === "1" && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            Ürün başarıyla kaydedildi.
          </div>
        )}

        {updated === "1" && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            Ürün başarıyla güncellendi.
          </div>
        )}

        {error === "notfound" && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            Ürün bulunamadı veya bu mağazaya ait değil.
          </div>
        )}

        {/* İSTATİSTİKLER */}

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">

          <Link
            href="/products"
            className="rounded-2xl border border-gray-200 bg-white p-5 transition hover:border-emerald-300 hover:shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-500">
                Toplam ürün
              </span>
              <Package className="text-emerald-700" size={21} />
            </div>

            <p className="mt-3 text-3xl font-bold">
              {allProducts.length}
            </p>

            <p className="mt-1 text-xs text-gray-400">
              Mağazadaki tüm ürünler
            </p>
          </Link>

          <Link
            href="/products"
            className="rounded-2xl border border-gray-200 bg-white p-5 transition hover:border-emerald-300 hover:shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-500">
                Aktif ürün
              </span>
              <Boxes className="text-blue-600" size={21} />
            </div>

            <p className="mt-3 text-3xl font-bold">
              {activeCount}
            </p>

            <p className="mt-1 text-xs text-gray-400">
              Satışa açık ürünler
            </p>
          </Link>

          <Link
            href={filterUrl({ stock: "low" })}
            className="rounded-2xl border border-gray-200 bg-white p-5 transition hover:border-orange-300 hover:shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-500">
                Azalan stok
              </span>
              <AlertTriangle className="text-orange-500" size={21} />
            </div>

            <p className="mt-3 text-3xl font-bold">
              {lowCount}
            </p>

            <p className="mt-1 text-xs text-gray-400">
              Minimum stok seviyesinde veya altında
            </p>
          </Link>

          <Link
            href={filterUrl({ stock: "empty" })}
            className="rounded-2xl border border-gray-200 bg-white p-5 transition hover:border-red-300 hover:shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-500">
                Stokta yok
              </span>
              <Package className="text-red-500" size={21} />
            </div>

            <p className="mt-3 text-3xl font-bold">
              {emptyCount}
            </p>

            <p className="mt-1 text-xs text-gray-400">
              Stok miktarı sıfır veya daha az
            </p>
          </Link>

        </section>

        {/* KATEGORİLER */}

        <section className="space-y-4">

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">
                Ürün kategorileri
              </h2>

              <p className="mt-1 text-sm text-gray-500">
                Yönetmek istediğin kategoriyi seç.
              </p>
            </div>

            <span className="text-sm text-gray-500">
              {categories.length} kategori
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">

            <Link
              href="/products"
              className={`group rounded-2xl border p-4 transition hover:shadow-sm ${
                !selectedCategory
                  ? "border-emerald-600 bg-emerald-50"
                  : "border-gray-200 bg-white hover:border-emerald-300"
              }`}
            >
              <div className="flex items-center justify-between">
                <LayoutGrid
                  size={23}
                  className="text-emerald-700"
                />
                <ChevronRight size={17} className="text-gray-400" />
              </div>

              <p className="mt-4 font-semibold">
                Tüm kategoriler
              </p>

              <p className="mt-1 text-xs text-gray-500">
                {allProducts.length} ürün
              </p>
            </Link>

            {categories.map((item) => (
              <Link
                key={item.id}
                href={filterUrl({
                  category: item.id,
                })}
                className={`group rounded-2xl border p-4 transition hover:shadow-sm ${
                  selectedCategory === item.id
                    ? "border-emerald-600 bg-emerald-50"
                    : "border-gray-200 bg-white hover:border-emerald-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <Package
                    size={23}
                    className="text-emerald-700"
                  />
                  <ChevronRight size={17} className="text-gray-400" />
                </div>

                <p className="mt-4 truncate font-semibold">
                  {item.name}
                </p>

                <p className="mt-1 text-xs text-gray-500">
                  {item._count.products} ürün
                </p>
              </Link>
            ))}

          </div>
        </section>

        {/* ÜRÜN LİSTESİ */}

        <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">

          <div className="border-b border-gray-100 p-5 sm:p-6">

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold">
                  {selectedCategory
                    ? categories.find(
                        (item) => item.id === selectedCategory,
                      )?.name ?? "Ürünler"
                    : "Bütün ürünler"}
                </h2>

                <p className="mt-1 text-sm text-gray-500">
                  {visibleProducts.length} ürün listeleniyor
                </p>
              </div>

              {canViewCosts && (
                <Link
                  href="/products/new"
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  <PackagePlus size={17} />
                  Ürün ekle
                </Link>
              )}
            </div>

            {/* ARAMA */}

            <form
              action="/products"
              method="GET"
              className="mt-5 flex flex-col gap-3 sm:flex-row"
            >
              {selectedCategory && (
                <input
                  type="hidden"
                  name="category"
                  value={selectedCategory}
                />
              )}

              {stockFilter && (
                <input
                  type="hidden"
                  name="stock"
                  value={stockFilter}
                />
              )}

              <div className="relative flex-1">
                <Search
                  size={19}
                  className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400"
                />

                <input
                  type="search"
                  name="q"
                  defaultValue={query}
                  placeholder="Ürün adı veya barkod ara..."
                  className="w-full rounded-xl border border-gray-200 bg-gray-50 py-3.5 pl-11 pr-4 text-sm outline-none transition focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              <button
                type="submit"
                className="rounded-xl bg-gray-900 px-6 py-3 text-sm font-semibold text-white transition hover:bg-gray-700"
              >
                Ara
              </button>

              {(query || stockFilter) && (
                <Link
                  href={
                    selectedCategory
                      ? `/products?category=${encodeURIComponent(selectedCategory)}`
                      : "/products"
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 py-3 text-sm font-medium hover:bg-gray-50"
                >
                  <X size={16} />
                  Temizle
                </Link>
              )}
            </form>

            {/* STOK FİLTRELERİ */}

            <div className="mt-4 flex flex-wrap gap-2">

              <Link
                href={filterUrl({ stock: "" })}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  !stockFilter
                    ? "bg-gray-900 text-white"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                Tüm stoklar
              </Link>

              <Link
                href={filterUrl({ stock: "low" })}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  stockFilter === "low"
                    ? "bg-orange-100 text-orange-800"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                Azalan stok
              </Link>

              <Link
                href={filterUrl({ stock: "empty" })}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  stockFilter === "empty"
                    ? "bg-red-100 text-red-800"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                Stokta olmayanlar
              </Link>

            </div>
          </div>

          {/* TABLO */}

          {visibleProducts.length === 0 ? (
            <div className="px-5 py-16 text-center">
              <Package
                size={42}
                className="mx-auto text-gray-300"
              />

              <h3 className="mt-4 font-semibold text-gray-800">
                Ürün bulunamadı
              </h3>

              <p className="mt-2 text-sm text-gray-500">
                Arama veya filtre kriterlerini değiştirebilirsin.
              </p>

              <Link
                href="/products"
                className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:underline"
              >
                Filtreleri temizle
                <ArrowUpRight size={16} />
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[950px] text-left text-sm">

                <thead className="border-b border-gray-100 bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-5 py-4">Ürün</th>
                    <th className="px-5 py-4">Barkod</th>
                    <th className="px-5 py-4">Kategori</th>
                    {canViewCosts && (
                      <th className="px-5 py-4 text-right">Alış</th>
                    )}
                    <th className="px-5 py-4 text-right">Satış</th>
                    <th className="px-5 py-4 text-right">Stok</th>
                    <th className="px-5 py-4 text-right">İşlem</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-100">

                  {visibleProducts.map((product) => {
                    const stock = Number(
                      product.inventory?.quantity ?? 0,
                    );

                    const minimum = Number(product.minStock);

                    const isEmpty = stock <= 0;

                    const isLow =
                      !isEmpty &&
                      minimum > 0 &&
                      stock <= minimum;

                    return (
                      <tr
                        key={product.id}
                        className="transition hover:bg-gray-50"
                      >
                        <td className="px-5 py-4">
                          <Link
                            href={`/products/${product.id}`}
                            className="font-semibold text-gray-900 hover:text-emerald-700 hover:underline"
                          >
                            {product.name}
                          </Link>

                          <div className="mt-1 text-xs text-gray-400">
                            {product.active
                              ? "Aktif ürün"
                              : "Pasif ürün"}
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex items-center gap-2 text-gray-600">
                            <Barcode size={16} className="shrink-0" />

                            <span className="max-w-44 truncate font-mono text-xs">
                              {product.barcodes.length > 0
                                ? product.barcodes
                                    .map((item) => item.barcode)
                                    .join(", ")
                                : "Barkod tanımlanmamış"}
                            </span>
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          <span className="rounded-lg bg-gray-100 px-2.5 py-1.5 text-xs font-medium text-gray-700">
                            {product.category?.name ?? "Kategorisiz"}
                          </span>
                        </td>

                        {canViewCosts && (
                          <td className="px-5 py-4 text-right tabular-nums text-gray-600">
                            {money(product.purchasePrice)}
                          </td>
                        )}

                        <td className="px-5 py-4 text-right font-semibold tabular-nums text-gray-900">
                          {money(product.salePrice)}
                        </td>

                        <td className="px-5 py-4 text-right">
                          <span
                            className={`inline-flex rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                              isEmpty
                                ? "bg-red-100 text-red-700"
                                : isLow
                                  ? "bg-orange-100 text-orange-700"
                                  : "bg-emerald-100 text-emerald-700"
                            }`}
                          >
                            {quantity(stock)}
                          </span>
                        </td>

                        <td className="px-5 py-4 text-right">
                          <div className="flex justify-end gap-2">
                            <Link
                              href={`/products/${product.id}`}
                              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800"
                            >
                              Profil
                            </Link>
                            <Link
                              href={`/products/${product.id}/stock`}
                              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                            >
                              Stok
                            </Link>
                            <Link
                              href={`/products/${product.id}/edit`}
                              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                            >
                              <Pencil size={14} />
                              Düzenle
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 bg-gray-50 px-5 py-4">
            <p className="text-xs text-gray-500">
              Gösterilen ürün: {visibleProducts.length}
            </p>

            <p className="text-xs text-gray-400">
              Ürün yönetimi
            </p>
          </div>

        </section>
      </div>
    </main>
  );
}