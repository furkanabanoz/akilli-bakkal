"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Calculator,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  ContactRound,
  FilePlus2,
  History,
  LayoutDashboard,
  Menu,
  Package,
  ShoppingCart,
  Tags,
  Truck,
  UsersRound,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";

import type { UserRole } from "@/generated/prisma/client";
import QuickNavigation from "@/components/quick-navigation";
import ThemeToggle from "@/components/theme-toggle";

type AppShellUser = {
  name: string;
  role: UserRole;
  storeName: string;
};

type NavigationItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  roles: readonly UserRole[];
};

const navigationSections: {
  label: string;
  items: NavigationItem[];
}[] = [
  {
    label: "GENEL",
    items: [
      {
        label: "Gösterge paneli",
        href: "/",
        icon: LayoutDashboard,
        roles: ["OWNER", "MANAGER", "CASHIER"],
      },
    ],
  },
  {
    label: "SATIŞ YÖNETİMİ",
    items: [
      {
        label: "Satış noktası",
        href: "/sales",
        icon: ShoppingCart,
        roles: ["OWNER", "MANAGER", "CASHIER"],
      },
      {
        label: "Satış geçmişi",
        href: "/sales/history",
        icon: History,
        roles: ["OWNER", "MANAGER", "CASHIER"],
      },
    ],
  },
  {
    label: "ÜRÜN VE STOK",
    items: [
      {
        label: "Ürünler",
        href: "/products",
        icon: Package,
        roles: ["OWNER", "MANAGER", "CASHIER"],
      },
      {
        label: "Kategoriler",
        href: "/categories",
        icon: Tags,
        roles: ["OWNER", "MANAGER"],
      },
    ],
  },
  {
    label: "İŞLETME YÖNETİMİ",
    items: [
      {
        label: "Müşteriler",
        href: "/customers",
        icon: ContactRound,
        roles: ["OWNER", "MANAGER"],
      },
      {
        label: "Satın alma",
        href: "/purchases",
        icon: FilePlus2,
        roles: ["OWNER", "MANAGER"],
      },
      {
        label: "Tedarikçiler",
        href: "/suppliers",
        icon: Truck,
        roles: ["OWNER", "MANAGER"],
      },
      {
        label: "Kasa ve giderler",
        href: "/cash",
        icon: Wallet,
        roles: ["OWNER", "MANAGER", "CASHIER"],
      },
      {
        label: "Muhasebe",
        href: "/accounting",
        icon: Calculator,
        roles: ["OWNER", "MANAGER"],
      },
      {
        label: "Raporlar",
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
    ],
  },
];

function isActivePath(pathname: string, href: string) {
  return href === "/"
    ? pathname === "/"
    : pathname === href || pathname.startsWith(`${href}/`);
}

function childPageLabel(pathname: string) {
  if (pathname === "/products/new") return "Yeni ürün";
  if (pathname.endsWith("/edit")) return "Düzenleme";
  if (pathname.endsWith("/stock")) return "Stok hareketi";
  if (/^\/products\/[^/]+$/.test(pathname)) return "Ürün ayrıntısı";
  if (/^\/customers\/[^/]+$/.test(pathname)) return "Müşteri ekstresi";
  if (/^\/suppliers\/[^/]+$/.test(pathname)) return "Tedarikçi ekstresi";
  if (/^\/sales\/history\/[^/]+$/.test(pathname)) return "Satış ayrıntısı";
  return null;
}

function roleLabel(role: UserRole) {
  switch (role) {
    case "OWNER":
      return "İşletme sahibi";
    case "MANAGER":
      return "Yönetici";
    case "CASHIER":
      return "Kasiyer";
    default:
      return "Kullanıcı";
  }
}

export default function AppShell({
  user,
  children,
}: Readonly<{
  user: AppShellUser;
  children: React.ReactNode;
}>) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const visibleSections = navigationSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => item.roles.includes(user.role)),
    }))
    .filter((section) => section.items.length > 0);

  const visibleItems = visibleSections.flatMap((section) => section.items);

  const activeItem = visibleItems
    .filter((item) => isActivePath(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length)[0];

  const childLabel = childPageLabel(pathname);

  const initials = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toLocaleUpperCase("tr-TR");

  return (
    <div className="min-h-screen bg-[#f7f8f7] text-slate-800 lg:flex">
      {mobileOpen && (
        <button
          type="button"
          aria-label="Menüyü kapat"
          className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        id="app-navigation"
        aria-label="Ana gezinme"
        className={`fixed inset-y-0 left-0 z-50 flex h-dvh flex-col border-r border-slate-200/80 bg-white transition-[width,transform] duration-200 ease-out lg:sticky lg:top-0 lg:z-20 ${
          mobileOpen
            ? "translate-x-0"
            : "-translate-x-full lg:translate-x-0"
        } ${
          collapsed
            ? "w-[248px] lg:w-[72px]"
            : "w-[248px] lg:w-[232px]"
        }`}
      >
        {/* Marka */}
        <div className="flex h-[64px] shrink-0 items-center justify-between border-b border-slate-100 px-4">
          <Link
            href="/"
            onClick={() => setMobileOpen(false)}
            className="flex min-w-0 items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <Image
              src="/icon.svg"
              alt="Akıllı Bakkal"
              width={35}
              height={35}
              priority
              className="size-[35px] shrink-0 rounded-lg"
            />
            <span className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
              <span className="block truncate text-[14px] font-bold tracking-tight text-slate-900">
                Akıllı Bakkal
              </span>
              <span className="mt-0.5 block text-[9px] font-medium tracking-[0.13em] text-slate-400">
                İŞLETME YÖNETİMİ
              </span>
            </span>
          </Link>

          <button
            type="button"
            aria-label={collapsed ? "Menüyü genişlet" : "Menüyü daralt"}
            aria-expanded={!collapsed}
            aria-controls="app-navigation"
            title={collapsed ? "Menüyü genişlet" : "Menüyü daralt"}
            className="hidden size-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 lg:flex"
            onClick={() => setCollapsed((value) => !value)}
          >
            <ChevronLeft
              size={16}
              className={`transition-transform ${collapsed ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            aria-label="Menüyü kapat"
            className="flex size-8 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 lg:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Mağaza bilgisi */}
        <div className="px-3 pb-2 pt-3">
          <div
            className={`flex min-h-[43px] items-center gap-2.5 rounded-lg border border-slate-100 bg-slate-50/80 px-2.5 ${
              collapsed ? "lg:justify-center lg:px-0" : ""
            }`}
            title={collapsed ? user.storeName : undefined}
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700">
              <Package size={15} strokeWidth={1.9} aria-hidden="true" />
            </span>
            <span className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
              <span className="block text-[9px] font-medium uppercase tracking-wider text-slate-400">
                Aktif mağaza
              </span>
              <span className="mt-0.5 block truncate text-[11px] font-semibold text-slate-700">
                {user.storeName}
              </span>
            </span>
          </div>
        </div>

        {/* Navigasyon */}
        <nav className="min-h-0 flex-1 space-y-[18px] overflow-y-auto px-3 py-3">
          {visibleSections.map((section) => (
            <section key={section.label}>
              <h2
                className={`mb-1.5 px-2 text-[9px] font-semibold tracking-[0.14em] text-slate-400 ${
                  collapsed ? "lg:hidden" : ""
                }`}
              >
                {section.label}
              </h2>

              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActivePath(pathname, item.href);

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        aria-label={collapsed ? item.label : undefined}
                        title={collapsed ? item.label : undefined}
                        onClick={() => setMobileOpen(false)}
                        className={`group relative flex h-[36px] items-center gap-2.5 rounded-md px-2.5 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                          active
                            ? "bg-emerald-50 font-semibold text-emerald-800"
                            : "font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                        } ${
                          collapsed ? "lg:justify-center lg:px-0" : ""
                        }`}
                      >
                        <Icon
                          size={16}
                          strokeWidth={active ? 2 : 1.8}
                          className={`shrink-0 transition-colors ${
                            active
                              ? "text-emerald-700"
                              : "text-slate-400 group-hover:text-slate-600"
                          }`}
                          aria-hidden="true"
                        />

                        <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>
                          {item.label}
                        </span>

                        {active && !collapsed && (
                          <span className="ml-auto size-1.5 shrink-0 rounded-full bg-emerald-600" />
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </nav>

        {/* Kullanıcı alanı */}
        <div className="shrink-0 border-t border-slate-100 p-3">
          <div
            className={`flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 ${
              collapsed ? "lg:justify-center" : ""
            }`}
            title={collapsed ? user.name : undefined}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-emerald-100 bg-emerald-50 text-[11px] font-bold text-emerald-800">
              {initials || "AB"}
            </span>

            <span className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
              <span className="block truncate text-[11px] font-semibold text-slate-800">
                {user.name}
              </span>
              <span className="mt-0.5 block truncate text-[10px] text-slate-400">
                {roleLabel(user.role)}
              </span>
            </span>
          </div>
        </div>
      </aside>

      {/* Ana çalışma alanı */}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex min-h-[58px] items-center justify-between gap-3 border-b border-slate-200/70 bg-white/95 px-3 backdrop-blur-md sm:px-5 lg:px-7">
          {/* Masaüstü sayfa yolu */}
          <div className="hidden min-w-0 flex-1 items-center lg:flex">
            <nav aria-label="Sayfa konumu">
              <ol className="flex min-w-0 items-center gap-2 text-[11px]">
                <li>
                  <Link
                    href="/"
                    className="text-slate-400 transition-colors hover:text-emerald-700"
                  >
                    Genel bakış
                  </Link>
                </li>

                {activeItem && activeItem.href !== "/" && (
                  <>
                    <li aria-hidden="true">
                      <ChevronRight size={13} className="text-slate-300" />
                    </li>
                    <li>
                      <Link
                        href={activeItem.href}
                        aria-current={!childLabel ? "page" : undefined}
                        className="font-medium text-slate-600 transition-colors hover:text-emerald-700"
                      >
                        {activeItem.label}
                      </Link>
                    </li>
                  </>
                )}

                {childLabel && (
                  <>
                    <li aria-hidden="true">
                      <ChevronRight size={13} className="text-slate-300" />
                    </li>
                    <li
                      aria-current="page"
                      className="font-semibold text-slate-800"
                    >
                      {childLabel}
                    </li>
                  </>
                )}
              </ol>
            </nav>
          </div>

          {/* Mobil başlık */}
          <div className="flex min-w-0 flex-1 items-center gap-2.5 lg:hidden">
            <button
              type="button"
              aria-label="Navigasyon menüsünü aç"
              aria-controls="app-navigation"
              aria-expanded={mobileOpen}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={18} aria-hidden="true" />
            </button>

            <span className="truncate text-xs font-semibold text-slate-700">
              {activeItem?.label ?? user.storeName}
            </span>
          </div>

          {/* Hızlı arama ve tema */}
          <div className="flex shrink-0 items-center gap-2">
            <QuickNavigation
              items={visibleItems.map(({ label, href }) => ({ label, href }))}
              searchRecords={user.role !== "CASHIER"}
            />
            <ThemeToggle />
          </div>
        </header>

        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
