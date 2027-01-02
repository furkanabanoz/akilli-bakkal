
import ProductTable from "./product-table";
import Link from "next/link";
import { redirect } from "next/navigation";
import StockIntegrityPanel from "./stock-integrity-panel";
import {
  PackagePlus,
  Package,
  Search,
  LayoutGrid,
  X,
  ChevronRight,
  ArrowLeft,
  CircleCheck,
  CircleX,
  SlidersHorizontal,
} from "lucide-react";

import { requireWorkspaceUser } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    created?: string | string[];
    updated?: string | string[];
    error?: string | string[];
    q?: string | string[];
    category?: string | string[];
    barcode?: string | string[];
    stock?: string | string[];
    status?: string | string[];
    audit?: string | string[];
  }>;
};

function getParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function ProductsPage({
  searchParams,
}: Props) {
  const user = await requireWorkspaceUser("/products");

  const canViewCosts = user.role !== "CASHIER";
  const canManage =
    user.role === "OWNER" || user.role === "MANAGER";

  const params = await searchParams;

  if (getParam(params.audit) === "1") {
    if (!canManage) redirect("/");
    return <StockIntegrityPanel storeId={user.storeId}/>;
  }

  const created = getParam(params.created);
  const updated = getParam(params.updated);
  const error = getParam(params.error);

  const query = getParam(params.q).trim().slice(0, 100);
  const selectedCategory = getParam(params.category);
  const barcodeFilter = getParam(params.barcode);
  const stockFilter = getParam(params.stock);
  const statusFilter = getParam(params.status);

  const storeId = user.storeId;

  // Kategoriler
  const categories = await prisma.category.findMany({
    where: { storeId },
    include: {
      _count: {
        select: { products: { where: { storeId } } },
      },
    },
    orderBy: { name: "asc" },
  });

  // Ürün sorgusu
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
        ? { categoryId: selectedCategory === "uncategorized" ? null : selectedCategory }
        : {}),

      ...(statusFilter === "active"
        ? { active: true }
        : statusFilter === "passive"
          ? { active: false }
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

  // Stok filtreleme
  const visibleProducts = products.filter((product) => {
    const stock = Number(
      product.inventory?.quantity ?? 0,
    );

    const minimum = Number(product.minStock);

    if (barcodeFilter === "missing" && product.barcodes.length) return false;
    if (barcodeFilter === "present" && !product.barcodes.length) return false;
    if (stockFilter === "empty") return stock <= 0;
    if (stockFilter === "available") return stock > 0;
    if (stockFilter === "low") {
      return (
        stock > 0 &&
        minimum > 0 &&
        stock <= minimum
      );
    }

    return true;
  });

  // Genel ürün istatistikleri
  const allProducts = await prisma.product.findMany({
    where: { storeId },
    select: {
      active: true,
      categoryId: true,
      minStock: true,
      inventory: {
        select: { quantity: true },
      },
    },
  });

  const scopedProducts = selectedCategory
    ? allProducts.filter(product => product.categoryId === (selectedCategory === "uncategorized" ? null : selectedCategory))
    : allProducts;
  const activeCount = scopedProducts.filter(
    (product) => product.active,
  ).length;

  const passiveCount =
    scopedProducts.length - activeCount;

  const emptyCount = scopedProducts.filter(
    (product) =>
      Number(product.inventory?.quantity ?? 0) <= 0,
  ).length;

  const lowCount = scopedProducts.filter((product) => {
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

  const uncategorizedCount = allProducts.filter(product => !product.categoryId).length;
  const categoryQuery = selectedCategory && selectedCategory !== "uncategorized" && categories.some(c => c.id === selectedCategory)
    ? new URLSearchParams({ category: selectedCategory }).toString() : "";
  const scopedUrl = (path: string) => selectedCategory === "uncategorized" && path === "/products/labels"
    ? `${path}?category=uncategorized` : categoryQuery ? `${path}?${categoryQuery}` : path;

  // Filtre bağlantıları
  const filterUrl = (options: {
    category?: string;
    stock?: string;
    status?: string;
  }) => {
    const search = new URLSearchParams();

    if (barcodeFilter) search.set("barcode", barcodeFilter);
    if (query) {
      search.set("q", query);
    }

    const category =
      options.category ?? selectedCategory;

    const stock =
      options.stock ?? stockFilter;

    const status =
      options.status ?? statusFilter;

    if (category) search.set("category", category);
    if (stock) search.set("stock", stock);
    if (status) search.set("status", status);

    const result = search.toString();

    return `/products${result ? `?${result}` : ""}`;
  };


  return (
    <main data-ui-page="products" className="[&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-emerald-700 min-h-screen bg-background text-foreground">

      {/* ÜST BAŞLIK */}

      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 bg-white px-4 py-2.5 sm:px-5">

        <div className="flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800">
            <Package size={23} />
          </div>

          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Ürün kataloğu
            </h1>
            <p className="text-xs text-gray-600">
              Ürünlerini, kategorilerini ve stoklarını yönet.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">

          <Link
            href="/"
            aria-label="Ana sayfa"
            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            <ArrowLeft size={18} />
            <span className="hidden sm:inline">
              Ana sayfa
            </span>
          </Link>

          {canManage && (
            <Link
              href={scopedUrl("/products/new")}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800"
            >
              <PackagePlus size={18} />
              Yeni ürün
            </Link>
          )}

          {canManage && (
            <details className="relative">
              <summary className="cursor-pointer rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold hover:bg-gray-50">
                Ürün işlemleri
              </summary>
              <nav aria-label="Ürün işlemleri" className="mt-1 grid rounded-lg border border-gray-200 bg-white p-1 shadow-md sm:absolute sm:right-0 sm:z-30 sm:w-52">
                <Link href="/products/counts" className="rounded-md px-3 py-2 text-sm hover:bg-emerald-50">Stok sayımları</Link>
                <Link href="/products/analysis" className="rounded-md px-3 py-2 text-sm hover:bg-emerald-50">Stok analizi</Link>
                <Link prefetch={false} href="/products?audit=1" className="rounded-md px-3 py-2 text-sm hover:bg-emerald-50">Stok tutarlılık denetimi</Link>
                <Link href={scopedUrl("/products/import")} className="rounded-md px-3 py-2 text-sm hover:bg-emerald-50">Excel / CSV aktar</Link>
                <Link href={scopedUrl("/products/pricing")} className="rounded-md px-3 py-2 text-sm hover:bg-emerald-50">Toplu fiyat</Link>
                <Link href="/products/campaigns" className="rounded-md px-3 py-2 text-sm hover:bg-emerald-50">Kampanyalar</Link>
                <Link href={scopedUrl("/products/labels")} className="rounded-md px-3 py-2 text-sm hover:bg-emerald-50">Raf etiketleri</Link>
              </nav>
            </details>
          )}

        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-4 p-3 sm:p-5">

        {canManage && <nav aria-label="Katalog yönetimi" className="flex flex-wrap gap-2 rounded-xl border border-border bg-card p-3 text-sm font-medium">
          <Link href="/categories" className="rounded-lg border px-3 py-2 hover:bg-muted">Kategorileri yönet</Link>
          <Link href={scopedUrl("/products/import")} className="rounded-lg border px-3 py-2 hover:bg-muted">Ürün listesini aktar</Link>
          <Link href={scopedUrl("/products/pricing")} className="rounded-lg border px-3 py-2 hover:bg-muted">{categoryQuery ? "Kategoriye toplu fiyat" : "Toplu fiyat yönetimi"}</Link>
          <Link href={scopedUrl("/products/labels")} className="rounded-lg border px-3 py-2 hover:bg-muted">{categoryQuery ? "Kategori etiketleri" : "Etiket yönetimi"}</Link>
        </nav>}

        {/* BİLDİRİMLER */}

        {created === "1" && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            <CircleCheck size={19} />
            Ürün başarıyla kaydedildi.
          </div>
        )}

        {updated === "1" && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            <CircleCheck size={19} />
            Ürün başarıyla güncellendi.
          </div>
        )}

        {error === "notfound" && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            <CircleX size={19} />
            Ürün bulunamadı veya bu mağazaya ait değil.
          </div>
        )}

        {error === "save" && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            İşlem kaydedilemedi. Lütfen tekrar dene.
          </div>
        )}

        {/* İSTATİSTİKLER */}

        <nav aria-label="Ürün ve stok durumu filtreleri" className="flex flex-wrap divide-x divide-border overflow-hidden rounded-xl border border-border bg-card">
          {[
            { label: selectedCategory ? "Kategorideki ürün" : "Toplam ürün", count: scopedProducts.length, href: filterUrl({ stock: "", status: "" }) },
            { label: "Aktif ürün", count: activeCount, href: filterUrl({ status: "active", stock: "" }) },
            { label: "Pasif ürün", count: passiveCount, href: filterUrl({ status: "passive", stock: "" }) },
            { label: "Azalan stok", count: lowCount, href: filterUrl({ stock: "low" }) },
            { label: "Stokta yok", count: emptyCount, href: filterUrl({ stock: "empty" }) },
          ].map(({ label, count, href }) => (
            <Link key={label} href={href} className="flex min-h-11 flex-1 items-center justify-between gap-2 border-b border-border px-3 py-2 text-sm hover:bg-muted sm:px-4">
              <span className="whitespace-nowrap text-muted-foreground">{label}</span>
              <span className="font-semibold tabular-nums">{count}</span>
            </Link>
          ))}
        </nav>

        {/* KATEGORİLER */}

        <section className="space-y-2">

          <div className="flex flex-wrap items-center justify-between gap-3">

            <div>
              <h2 className="text-xl font-bold">
                Ürün kategorileri
              </h2>

              <p className="mt-1 text-sm text-gray-600">
                Bir kategori seçerek ürünleri daraltabilirsin.
              </p>
            </div>

            <span className="text-sm text-gray-600">
              {categories.length} kategori
            </span>

          </div>

          <div className="grid max-h-40 grid-cols-2 gap-2 overflow-y-auto p-1 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">

            <Link
              href={filterUrl({ category: "" })}
              className={`group min-w-0 rounded-lg border p-2 transition hover:shadow-sm ${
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
                <ChevronRight size={17} className="text-gray-600" />
              </div>

              <p className="mt-1 text-sm font-semibold">
                Tüm kategoriler
              </p>

              <p className="mt-1 text-xs text-gray-600">
                {allProducts.length} ürün
              </p>
            </Link>

            <Link href={filterUrl({ category: "uncategorized" })} aria-current={selectedCategory === "uncategorized" ? "true" : undefined}
              className="rounded-lg border bg-card p-2 text-sm aria-[current=true]:border-emerald-600 aria-[current=true]:bg-emerald-50">
              <Package size={23} className="text-emerald-700" />
              <p className="mt-1 font-semibold">Kategorisiz</p>
              <p className="mt-1 text-xs text-muted-foreground">{uncategorizedCount} ürün</p>
            </Link>
            {categories.map((item) => (
              <Link
                key={item.id}
                href={filterUrl({ category: item.id })}
                className={`group min-w-0 rounded-lg border p-2 transition hover:shadow-sm ${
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
                  <ChevronRight size={17} className="text-gray-600" />
                </div>

                <p className="mt-1 text-sm font-semibold [overflow-wrap:anywhere]">
                  {item.name}
                </p>

                <p className="mt-1 text-xs text-gray-600">
                  {item._count.products} ürün
                </p>
              </Link>
            ))}

          </div>
        </section>

        {/* ÜRÜN LİSTESİ BAŞLANGICI */}

        <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">

          <div className="border-b border-gray-100 p-3 sm:p-4">

            <div className="flex flex-wrap items-center justify-between gap-3">

              <div>
                <h2 className="text-xl font-bold">
                  {selectedCategory === "uncategorized" ? "Kategorisiz ürünler" : selectedCategory
                    ? categories.find(
                        (item) => item.id === selectedCategory,
                      )?.name ?? "Ürünler"
                    : "Bütün ürünler"}
                </h2>

                <p className="mt-1 text-sm text-gray-600">
                  {visibleProducts.length} ürün listeleniyor
                </p>
              </div>

              {canManage && (
                <Link
                  href={scopedUrl("/products/new")}
                  className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  <PackagePlus size={17} />
                  Ürün ekle
                </Link>
              )}

            </div>

            {/* ARAMA */}

            <form
              key={filterUrl({})}
              data-testid="products-filters"
              action="/products"
              method="GET"
              className="mt-3 flex flex-col gap-2 lg:flex-row lg:flex-wrap"
            >

              <select name="category" aria-label="Kategori filtresi" defaultValue={selectedCategory}
                className="min-w-0 max-w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm sm:max-w-52">
                <option value="">Tüm kategoriler</option>
                <option value="uncategorized">Kategorisiz</option>
                {categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>

              {stockFilter && (
                <input
                  type="hidden"
                  name="stock"
                  value={stockFilter}
                />
              )}

              {statusFilter && (
                <input
                  type="hidden"
                  name="status"
                  value={statusFilter}
                />
              )}

              <div className="relative min-w-0 flex-1">
                <Search
                  size={19}
                  className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-600"
                />

                <input
                  type="search"
                  aria-label="Ürün adı veya barkod"
                  name="q"
                  defaultValue={query}
                  maxLength={100}
                  placeholder="Ürün adı veya barkod ara..."
                  className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2.5 pl-11 pr-4 text-sm outline-none transition focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <select name="barcode" aria-label="Barkod durumu" defaultValue={barcodeFilter}
                className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
                <option value="">Tüm barkod durumları</option>
                <option value="present">Barkodlu</option>
                <option value="missing">Barkodsuz</option>
              </select>

              <button
                type="submit"
                className="rounded-lg bg-gray-900 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-gray-700"
              >
                Ara
              </button>

              {(query || stockFilter || statusFilter || selectedCategory || barcodeFilter) && (
                <Link
                  href="/products" data-testid="products-reset"
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-medium hover:bg-gray-50"
                >
                  <X size={16} />
                  Temizle
                </Link>
              )}

            </form>

            {/* FİLTRELER */}

            <div className="mt-3 grid items-center gap-2 lg:grid-cols-[auto_1fr]">

              <div className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                <SlidersHorizontal size={17} />
                Stok durumu
              </div>

              <div className="flex flex-wrap gap-2">

                <Link
                  href={filterUrl({ stock: "" })}
                  aria-current={!stockFilter ? "true" : undefined}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    !stockFilter
                      ? "bg-gray-900 text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  Tüm stoklar
                </Link>

                <Link
                  href={filterUrl({ stock: "available" })}
                  aria-current={stockFilter === "available" ? "true" : undefined}
                  className="rounded-lg bg-gray-100 px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-200 aria-[current=true]:bg-emerald-100 aria-[current=true]:text-emerald-800"
                >
                  Stokta var
                </Link>

                <Link
                  href={filterUrl({ stock: "low" })}
                  aria-current={stockFilter === "low" ? "true" : undefined}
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
                  aria-current={stockFilter === "empty" ? "true" : undefined}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    stockFilter === "empty"
                      ? "bg-red-100 text-red-800"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  Stokta olmayanlar
                </Link>

              </div>

              <div className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                <CircleCheck size={17} />
                Ürün durumu
              </div>

              <div className="flex flex-wrap gap-2">

                <Link
                  href={filterUrl({ status: "" })}
                  aria-current={!statusFilter ? "true" : undefined}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    !statusFilter
                      ? "bg-gray-900 text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  Tüm ürünler
                </Link>

                <Link
                  href={filterUrl({ status: "active" })}
                  aria-current={statusFilter === "active" ? "true" : undefined}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    statusFilter === "active"
                      ? "bg-blue-100 text-blue-800"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  Aktif
                </Link>

                <Link
                  href={filterUrl({ status: "passive" })}
                  aria-current={statusFilter === "passive" ? "true" : undefined}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    statusFilter === "passive"
                      ? "bg-gray-200 text-gray-800"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  Pasif
                </Link>

              </div>

            </div>
          </div>


          {/* ÜRÜN TABLOSU */}

          {visibleProducts.length === 0 && (
            <div className="px-5 py-16 text-center">

              <Package
                size={44}
                className="mx-auto text-gray-300"
              />

              <h3 className="mt-4 font-semibold text-gray-800">
                Ürün bulunamadı
              </h3>

              <p className="mt-2 text-sm text-gray-600">
                Arama veya filtre kriterlerini değiştirebilirsin.
              </p>

              <Link
                href="/products"
                className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:underline"
              >
                <X size={16} />
                Bütün filtreleri temizle
              </Link>

            </div>
          )}
            <ProductTable
              key={filterUrl({})}
              preferenceKey={`products.columns.v1:${storeId}:${user.id}`}
              canManage={canManage}
              canViewCosts={canViewCosts}
              categories={categories.map(({ id, name }) => ({ id, name }))}
              products={visibleProducts.map(product => ({
                id: product.id,
                name: product.name,
                active: product.active,
                categoryId: product.categoryId,
                category: product.category,
                barcodes: product.barcodes,
                salePrice: Number(product.salePrice),
                purchasePrice: canViewCosts ? Number(product.purchasePrice) : null,
                stock: Number(product.inventory?.quantity ?? 0),
                minStock: Number(product.minStock),
              }))}
            />

          {/* ALT BİLGİ */}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 bg-gray-50 px-3 py-2">

            <p className="text-xs text-gray-600">
              Gösterilen ürün: {visibleProducts.length}
            </p>

            <p className="text-xs text-gray-600">
              Toplam ürün: {allProducts.length}
            </p>

          </div>

        </section>

      </div>
    </main>
  );
}
