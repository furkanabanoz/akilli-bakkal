"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Boxes,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  ContactRound,
  FilePlus2,
  History,
  LayoutDashboard,
  Menu,
  Package,
  ShoppingBasket,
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
    label: "Genel",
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
    label: "Satış",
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
    label: "Ürün ve stok",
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
    label: "İşletme",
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
  if (pathname.endsWith("/edit")) return "Ürünü düzenle";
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
    <div className="min-h-screen bg-slate-50 lg:flex">
      {mobileOpen && (
        <button
          type="button"
          aria-label="Menüyü kapat"
          className="fixed inset-0 z-40 bg-slate-950/45 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        id="app-navigation"
        aria-label="Ana gezinme"
        className={`fixed inset-y-0 left-0 z-50 h-dvh flex-col border-r border-slate-800 bg-slate-950 text-slate-100 shadow-xl transition-[width,transform] duration-200 lg:sticky lg:top-0 lg:z-20 lg:translate-x-0 lg:shadow-none ${
          mobileOpen
            ? "flex translate-x-0"
            : "hidden -translate-x-full lg:flex"
        } ${collapsed ? "w-72 lg:w-20" : "w-72 lg:w-64"}`}
      >
        <div className="flex h-[4.5rem] shrink-0 items-center justify-between border-b border-white/10 px-4">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            onClick={() => setMobileOpen(false)}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-950/30">
              <ShoppingBasket size={21} aria-hidden="true" />
            </span>
            <span className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
              <span className="block truncate text-sm font-semibold tracking-tight text-white">
                Akıllı Bakkal
              </span>
              <span className="block truncate text-xs text-slate-400">
                İşletme yönetimi
              </span>
            </span>
          </Link>

          <button
            type="button"
            aria-label={collapsed ? "Menüyü genişlet" : "Menüyü daralt"}
            aria-expanded={!collapsed}
            aria-controls="app-navigation"
            className="hidden size-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 lg:flex"
            onClick={() => setCollapsed((value) => !value)}
          >
            <ChevronLeft
              size={17}
              className={collapsed ? "rotate-180" : ""}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            aria-label="Menüyü kapat"
            className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 lg:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <X size={19} aria-hidden="true" />
          </button>
        </div>

        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex items-center gap-3 rounded-xl bg-white/[0.06] p-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 text-blue-300">
              <Boxes size={18} aria-hidden="true" />
            </span>
            <span className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
              <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                Aktif mağaza
              </span>
              <span className="mt-0.5 block truncate text-sm font-medium text-slate-100">
                {user.storeName}
              </span>
            </span>
          </div>
        </div>

        <nav className="min-h-0 flex-1 space-y-6 overflow-y-auto px-3 py-5">
          {visibleSections.map((section) => (
            <div key={section.label}>
              <h2
                className={`mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500 ${
                  collapsed ? "lg:hidden" : ""
                }`}
              >
                {section.label}
              </h2>
              <ul className="space-y-1">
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
                        className={`group flex min-h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                          active
                            ? "bg-blue-600 text-white shadow-sm shadow-blue-950/30"
                            : "text-slate-300 hover:bg-white/[0.08] hover:text-white"
                        } ${collapsed ? "lg:justify-center lg:px-0" : ""}`}
                      >
                        <Icon
                          size={18}
                          className={`shrink-0 ${
                            active
                              ? "text-white"
                              : "text-slate-400 group-hover:text-slate-200"
                          }`}
                          aria-hidden="true"
                        />
                        <span
                          className={`truncate ${
                            collapsed ? "lg:hidden" : ""
                          }`}
                        >
                          {item.label}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-white/10 p-3">
          <div className="flex items-center gap-3 rounded-xl p-2">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-semibold text-slate-100">
              {initials || "AB"}
            </span>
            <span className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
              <span className="block truncate text-sm font-medium text-slate-100">
                {user.name}
              </span>
              <span className="block truncate text-xs text-slate-400">
                {roleLabel(user.role)}
              </span>
            </span>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="hidden min-w-0 flex-1 items-center gap-2 text-sm lg:flex">
            <nav aria-label="İçerik yolu" className="min-w-0">
              <ol className="flex min-w-0 items-center gap-2">
                <li className="shrink-0">
                  <Link
                    href="/"
                    className="text-gray-500 transition hover:text-gray-900"
                  >
                    Gösterge paneli
                  </Link>
                </li>
                {activeItem && activeItem.href !== "/" && (
                  <>
                    <li aria-hidden="true">
                      <ChevronRight
                        size={14}
                        className="text-gray-400"
                      />
                    </li>
                    <li className="truncate">
                      <Link
                        href={activeItem.href}
                        aria-current={!childLabel ? "page" : undefined}
                        className="text-gray-700 transition hover:text-gray-900"
                      >
                        {activeItem.label}
                      </Link>
                    </li>
                  </>
                )}
                {childLabel && (
                  <>
                    <li aria-hidden="true">
                      <ChevronRight
                        size={14}
                        className="text-gray-400"
                      />
                    </li>
                    <li
                      aria-current="page"
                      className="truncate font-medium text-gray-900"
                    >
                      {childLabel}
                    </li>
                  </>
                )}
              </ol>
            </nav>
          </div>

          <div className="flex min-w-0 flex-1 items-center gap-3 lg:hidden">
            <button
              type="button"
              aria-label="Navigasyon menüsünü aç"
              aria-controls="app-navigation"
              aria-expanded={mobileOpen}
              className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={19} aria-hidden="true" />
            </button>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
              {user.storeName}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <QuickNavigation
              items={visibleItems.map(({ label, href }) => ({ label, href }))}
              searchRecords={user.role !== "CASHIER"}
            />
            <ThemeToggle />
          </div>
        </header>

        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
