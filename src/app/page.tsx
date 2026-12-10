
import Link from "next/link";
import {
  Boxes,
  CircleAlert,
  LayoutDashboard,
  Package,
  PackagePlus,
  Search,
  ShoppingBasket,
  ShoppingCart,
  Banknote,
  ChartNoAxesCombined,
  ArrowRight,
  History,
  UsersRound,
  Tags,
  ContactRound,
  Truck,
  FilePlus2,
  Wallet,
} from "lucide-react";

import { requireUser } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import LogoutButton from "@/components/logout-button";

export const dynamic = "force-dynamic";

const quantityFormat = new Intl.NumberFormat("tr-TR", {
  maximumFractionDigits: 3,
});

const currencyFormat = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
});

const dateFormat = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "long",
});

const navigation = [
  {
    label: "Ana Sayfa",
    href: "/",
    icon: LayoutDashboard,
    roles: ["OWNER", "MANAGER", "CASHIER"],
  },
  {
    label: "Ürünler",
    href: "/products",
    icon: Package,
    roles: ["OWNER", "MANAGER", "CASHIER"],
  },
  {
    label: "Satış Yap",
    href: "/sales",
    icon: ShoppingCart,
    roles: ["OWNER", "MANAGER", "CASHIER"],
  },
  {
    label: "Satış Geçmişi",
    href: "/sales/history",
    icon: History,
    roles: ["OWNER", "MANAGER", "CASHIER"],
  },
  {
    label: "Satış Raporları",
    href: "/reports",
    icon: ChartNoAxesCombined,
    roles: ["OWNER", "MANAGER"],
  },
  {
    label: "Personel",
    href: "/staff",
    icon: UsersRound,
    roles: ["OWNER"],
  },
  {
    label: "Kategoriler",
    href: "/categories",
    icon: Tags,
    roles: ["OWNER", "MANAGER"],
  },
  {
    label: "Müşteriler",
    href: "/customers",
    icon: ContactRound,
    roles: ["OWNER", "MANAGER"],
  },
  {
    label: "Tedarikçiler",
    href: "/suppliers",
    icon: Truck,
    roles: ["OWNER", "MANAGER"],
  },
  {
    label: "Alış Faturaları",
    href: "/purchases",
    icon: FilePlus2,
    roles: ["OWNER", "MANAGER"],
  },
  {
    label: "Kasa ve Giderler",
    href: "/cash",
    icon: Wallet,
    roles: ["OWNER", "MANAGER", "CASHIER"],
  },
] as const;

export default async function Home() {
  const user = await requireUser();
  const storeId = user.storeId;

  const [
    store,
    totalProducts,
    activeProducts,
    inventory,
    recentProducts,
  ] = await Promise.all([
    prisma.store.findUnique({
      where: { id: storeId },
      select: { name: true },
    }),

    prisma.product.count({
      where: { storeId },
    }),

    prisma.product.count({
      where: {
        storeId,
        active: true,
      },
    }),

    prisma.inventory.findMany({
      where: {
        storeId,
        product: {
          active: true,
        },
      },
      select: {
        quantity: true,
        product: {
          select: {
            id: true,
            name: true,
            minStock: true,
            category: {
              select: { name: true },
            },
          },
        },
      },
    }),

    prisma.product.findMany({
      where: { storeId },
      select: {
        id: true,
        name: true,
        salePrice: true,
        active: true,
        category: {
          select: { name: true },
        },
        inventory: {
          select: { quantity: true },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 5,
    }),
  ]);

  const lowStock = inventory
    .filter(
      (item) =>
        Number(item.quantity) <= Number(item.product.minStock),
    )
    .sort(
      (a, b) =>
        Number(a.quantity) - Number(b.quantity),
    );

  const totalStock = inventory.reduce(
    (sum, item) => sum + Number(item.quantity),
    0,
  );

  const stats = [
    {
      label: "Toplam ürün",
      value: String(totalProducts),
      description: `${activeProducts} aktif ürün`,
      icon: Package,
      href: "/products",
    },
    {
      label: "Toplam stok",
      value: quantityFormat.format(totalStock),
      description: "Aktif ürünlerin toplam miktarı",
      icon: Boxes,
      href: "/products",
    },
    {
      label: "Kritik stok",
      value: `${lowStock.length} ürün`,
      description: "Minimum seviyede veya altında",
      icon: CircleAlert,
      href: "/products",
    },
    {
      label: "Satış raporu",
      value: "Satış geçmişi",
      description: "Gerçekleşen satışları görüntüle",
      icon: ChartNoAxesCombined,
      href: "/sales/history",
    },
  ];

  const storeName = store?.name ?? "Mağaza";
  const userName = user.name ?? "Hoş geldin";

  return (
    <main className="min-h-screen bg-[#f7f8fa] text-[#202923]">
      <div className="flex min-h-screen">

        {/* SOL MENÜ */}
        <aside className="hidden w-60 shrink-0 flex-col border-r border-gray-200 bg-white px-4 py-6 lg:flex">
          <Link
            href="/"
            className="mb-10 flex items-center gap-3 px-2"
          >
            <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <ShoppingBasket size={23} />
            </span>

            <span>
              <span className="block text-lg font-bold">
                Akıllı Bakkal
              </span>
              <span className="block text-xs text-gray-500">
                İşletme yönetimi
              </span>
            </span>
          </Link>

          <p className="mb-3 px-3 text-xs font-semibold text-gray-400">
            MENÜ
          </p>

          <nav aria-label="Ana menü" className="space-y-1">
            {navigation
  .filter((item) =>
  (item.roles as readonly string[]).includes(user.role)
)
  .map((item) => {
              const Icon = item.icon;
              const isActive = item.href === "/";

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition ${
                    isActive
                      ? "bg-emerald-50 text-emerald-800"
                      : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                  }`}
                >
                  <Icon size={19} aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="mt-8 space-y-1">
            <p className="mb-3 px-3 text-xs font-semibold text-gray-400">
              DİĞER
            </p>

            <Link
              href="/sales"
              className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-gray-600 transition hover:bg-gray-50 hover:text-gray-900"
            >
              <ShoppingCart size={19} aria-hidden="true" />
              Satış ekranı
              <span className="ml-auto text-xs text-emerald-700">
                Açık
              </span>
            </Link>

            <Link
              href="/sales/history"
              className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-gray-600 transition hover:bg-gray-50 hover:text-gray-900"
            >
              <Banknote size={19} aria-hidden="true" />
              Satış kayıtları
            </Link>
          </div>

          <div className="mt-auto rounded-2xl bg-emerald-50 p-4">
            <p className="text-sm font-semibold">
              İşletme özeti
            </p>
            <p className="mt-2 text-xs leading-5 text-gray-600">
              {storeName} için ürünlerini ve stoklarını
              buradan takip edebilirsin.
            </p>
          </div>
        </aside>

        {/* ANA İÇERİK */}
        <section className="min-w-0 flex-1">
          <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-4 sm:px-8">
            <div>
              <p className="text-sm font-semibold">Ana Sayfa</p>
              <p className="text-xs text-gray-500">
                {storeName} · İşletme özeti
              </p>
            </div>

            <div className="flex items-center gap-3">
              <Link
                href="/products"
                aria-label="Ürünlerde ara"
                className="rounded-xl border border-gray-200 p-2.5 text-gray-600 transition hover:bg-gray-50"
              >
                <Search size={19} aria-hidden="true" />
              </Link>
              <LogoutButton />
            </div>
          </header>

          <div className="mx-auto max-w-[1500px] space-y-7 p-4 sm:p-8">

            {/* KARŞILAMA */}
            <section>
              <p className="text-sm text-gray-500">
                {dateFormat.format(new Date())}
              </p>

              <h1 className="mt-1 text-2xl font-bold sm:text-3xl">
                Merhaba, {userName}!
              </h1>

              <p className="mt-2 text-sm text-gray-500">
                İşletmenin güncel ürün ve stok durumu.
              </p>
            </section>

            {/* İSTATİSTİKLER */}
            <section
              aria-label="İşletme istatistikleri"
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4"
            >
              {stats.map((stat) => {
                const Icon = stat.icon;

                return (
                  <Link
                    key={stat.label}
                    href={stat.href}
                    className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-emerald-200 hover:shadow-md"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm text-gray-500">
                        {stat.label}
                      </p>

                      <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
                        <Icon size={20} aria-hidden="true" />
                      </span>
                    </div>

                    <p className="mt-4 break-words text-2xl font-bold">
                      {stat.value}
                    </p>

                    <p className="mt-3 text-xs text-gray-500">
                      {stat.description}
                    </p>
                  </Link>
                );
              })}
            </section>

                    {/* HIZLI İŞLEMLER */}
        <section
          id="hizli-islemler"
          className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6"
        >
          <h2 className="font-semibold">Hızlı işlemler</h2>

          <p className="mt-1 text-sm text-gray-500">
            Sık kullandığın işlemlere kolayca ulaş.
          </p>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Yalnızca OWNER ve MANAGER ürün ekleyebilir */}
            {(user.role === "OWNER" ||
              user.role === "MANAGER") && (
              <Link
                href="/products/new"
                className="flex min-h-24 flex-col justify-between rounded-xl bg-emerald-700 p-4 text-white transition hover:bg-emerald-800"
              >
                <PackagePlus size={21} aria-hidden="true" />

                <span className="text-sm font-semibold">
                  Yeni ürün ekle →
                </span>
              </Link>
            )}

            {/* Ürün listesi */}
            <Link
              href="/products"
              className="flex min-h-24 flex-col justify-between rounded-xl border border-gray-200 p-4 transition hover:bg-gray-50"
            >
              <Package
                size={21}
                className="text-emerald-700"
                aria-hidden="true"
              />

              <span className="text-sm font-semibold">
                Ürün listesini görüntüle →
              </span>
            </Link>

            {/* Satış ekranı */}
            <Link
              href="/sales"
              className="flex min-h-24 flex-col justify-between rounded-xl border border-gray-200 p-4 transition hover:border-emerald-200 hover:bg-emerald-50"
            >
              <ShoppingCart
                size={21}
                className="text-emerald-700"
                aria-hidden="true"
              />

              <span className="text-sm font-semibold">
                Yeni satış yap →
              </span>
            </Link>

            {/* Satış geçmişi */}
            <Link
              href="/sales/history"
              className="flex min-h-24 flex-col justify-between rounded-xl border border-gray-200 p-4 transition hover:border-emerald-200 hover:bg-emerald-50"
            >
              <History
                size={21}
                className="text-emerald-700"
                aria-hidden="true"
              />

              <span className="text-sm font-semibold">
                Satış geçmişini görüntüle →
              </span>
            </Link>

            {/* Yalnızca OWNER ve MANAGER raporları görüntüleyebilir */}
            {(user.role === "OWNER" ||
              user.role === "MANAGER") && (
              <Link
                href="/reports"
                className="flex min-h-24 flex-col justify-between rounded-xl border border-gray-200 p-4 transition hover:border-emerald-200 hover:bg-emerald-50"
              >
                <ChartNoAxesCombined
                  size={21}
                  className="text-emerald-700"
                  aria-hidden="true"
                />

                <span className="text-sm font-semibold">
                  Satış raporlarını görüntüle →
                </span>
              </Link>
            )}
          </div>
        </section>


            {/* SON GÜNCELLENEN ÜRÜNLER VE KRİTİK STOKLAR */}
            <div className="grid grid-cols-1 gap-6 2xl:grid-cols-[1.2fr_1fr]">

              {/* SON GÜNCELLENEN ÜRÜNLER */}
              <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
                <div className="flex items-center justify-between border-b border-gray-100 p-5">
                  <div>
                    <h2 className="font-semibold">
                      Son güncellenen ürünler
                    </h2>
                    <p className="mt-1 text-sm text-gray-500">
                      Veritabanındaki son beş ürün
                    </p>
                  </div>

                  <Link
                    href="/products"
                    className="flex items-center gap-1 text-sm text-emerald-700 hover:text-emerald-900"
                  >
                    Tümünü gör
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>

                {recentProducts.length === 0 ? (
                  <div className="p-8 text-center">
                    <Package
                      size={32}
                      className="mx-auto text-gray-400"
                      aria-hidden="true"
                    />

                    <p className="mt-3 text-sm font-medium">
                      Henüz ürün eklenmemiş
                    </p>
                    <p className="mt-1 text-sm text-gray-500">
                      İlk ürününü ekleyerek başlayabilirsin.
                    </p>

                    <Link
                      href="/products/new"
                      className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
                    >
                      <PackagePlus size={17} aria-hidden="true" />
                      Ürün ekle
                    </Link>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {recentProducts.map((product) => (
                      <div
                        key={product.id}
                        className="flex items-center justify-between gap-4 px-5 py-4"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {product.name}
                          </p>

                          <p className="mt-1 text-xs text-gray-500">
                            {product.category?.name ?? "Kategorisiz"}
                            {!product.active ? " · Pasif" : ""}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="text-sm font-semibold">
                            {currencyFormat.format(
                              Number(product.salePrice),
                            )}
                          </p>

                          <p className="mt-1 text-xs text-gray-500">
                            Stok:{" "}
                            {quantityFormat.format(
                              Number(product.inventory?.quantity ?? 0),
                            )}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* KRİTİK STOKLAR */}
              <section className="rounded-2xl border border-gray-200 bg-white">
                <div className="flex items-center justify-between border-b border-gray-100 p-5">
                  <div>
                    <h2 className="font-semibold">
                      Kritik stoklar
                    </h2>
                    <p className="mt-1 text-sm text-gray-500">
                      Minimum seviyesinde veya altında olan ürünler
                    </p>
                  </div>

                  <CircleAlert
                    size={20}
                    className="text-amber-600"
                    aria-hidden="true"
                  />
                </div>

                {lowStock.length === 0 ? (
                  <div className="p-8 text-center">
                    <Boxes
                      size={30}
                      className="mx-auto text-emerald-600"
                      aria-hidden="true"
                    />

                    <p className="mt-3 text-sm font-medium">
                      Kritik stok bulunmuyor
                    </p>
                    <p className="mt-1 text-sm text-gray-500">
                      Kayıtlı stoklar minimum seviyenin üzerinde.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100 px-5">
                    {lowStock.slice(0, 8).map((record) => (
                      <div
                        key={record.product.id}
                        className="flex items-center justify-between gap-3 py-4"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {record.product.name}
                          </p>

                          <p className="mt-1 text-xs text-gray-500">
                            {record.product.category?.name ?? "Kategorisiz"}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="text-sm font-semibold text-amber-700">
                            {quantityFormat.format(
                              Number(record.quantity),
                            )}
                          </p>

                          <p className="mt-1 text-xs text-gray-400">
                            Min.{" "}
                            {quantityFormat.format(
                              Number(record.product.minStock),
                            )}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <Link
                  href="/products"
                  className="flex items-center justify-center gap-2 border-t border-gray-100 p-4 text-sm font-medium text-emerald-700 hover:bg-gray-50"
                >
                  Ürün yönetimine git
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </section>
            </div>

            {/* ALT BİLGİ */}
            <footer className="border-t border-gray-200 py-5 text-xs text-gray-400">
              © {new Date().getFullYear()} Akıllı Bakkal
              {" · "}
              İşletme yönetimi
            </footer>
          </div>
        </section>
      </div>
    </main>
  );
}
