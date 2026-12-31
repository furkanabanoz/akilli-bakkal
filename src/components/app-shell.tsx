"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import UnsavedFormGuard from "./unsaved-form-guard";
import {
  Calculator,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  ContactRound,
  CreditCard,
  FilePlus2,
  History,
  LayoutDashboard,
  Menu,
  Package,
  ShoppingCart,

  Truck,
  UsersRound,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";

import type { UserRole } from "@/generated/prisma/client";
import QuickNavigation from "@/components/quick-navigation";
import LogoutButton from "@/components/logout-button";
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
        label: "Akıllı İşletme Merkezi",
        href: "/intelligence",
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
        label: "Ürün Kataloğu",
        href: "/products",
        icon: Package,
        roles: ["OWNER", "MANAGER", "CASHIER"],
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
      {
        label: "Aboneliğim",
        href: "/subscription",
        icon: CreditCard,
        roles: ["OWNER"],
      },
    ],
  },
];

function isActivePath(pathname: string, href: string) {
  return href === "/products" && pathname === "/categories"
    ? true
    : href === "/"
    ? pathname === "/"
    : pathname === href || pathname.startsWith(`${href}/`);
}

function childPageLabel(pathname: string) {
  const sections: Record<string, string> = {
    "/sales/payment-terminal": "Cihaz ve ödeme kurulumu",
    "/customers/growth": "Müşteri büyüme merkezi",
    "/products/analysis": "Stok analizi",
    "/products/counts": "Stok sayımları",
    "/products/import": "Ürün aktarımı",
    "/products/labels": "Etiketler",
    "/products/pricing": "Fiyat yönetimi",
    "/products/campaigns": "Kampanyalar",
    "/purchases/orders": "Satın alma siparişleri",
    "/cash/plan": "Aylık bütçe",
    "/accounting/backups": "Yedekleme ve kurtarma",
  };
  if (sections[pathname]) return sections[pathname];
  if (pathname.startsWith("/products/counts/")) return "Sayım ayrıntısı";
  if (pathname.endsWith("/supplier-prices")) return "Tedarikçi fiyatları";
  if (pathname.endsWith("/packages")) return "Ambalajlar";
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

  const trigger = useRef<HTMLButtonElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const button = trigger.current;
    const desktop = window.matchMedia("(min-width: 64rem)");
    const close = () => setMobileOpen(false);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dismiss.current?.focus();
    desktop.addEventListener("change", close);
    return () => {
      desktop.removeEventListener("change", close);
      document.body.style.overflow = overflow;
      if (!desktop.matches) button?.focus();
    };
  }, [mobileOpen]);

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
    <div className="min-h-screen bg-background text-foreground lg:flex">
      <UnsavedFormGuard />
      <a href="#workspace-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-card focus:p-3" hidden={mobileOpen}>İçeriğe geç</a>
      {mobileOpen && (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-slate-950/45 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        id="app-navigation"
        data-ui-sidebar
        role={mobileOpen ? "dialog" : undefined}
        aria-modal={mobileOpen || undefined}
        onKeyDown={(event) => {
          if (event.key === "Escape") setMobileOpen(false);
        }}
        aria-label="Ana gezinme"
        className={`fixed inset-y-0 left-0 z-50 flex h-dvh max-w-[90vw] shrink-0 flex-col motion-reduce:transition-none border-r border-border bg-card text-card-foreground transition-[width,transform] duration-150 ease-out lg:sticky lg:top-0 lg:z-20 ${
          mobileOpen
            ? "translate-x-0"
            : "invisible -translate-x-full lg:visible lg:translate-x-0"
        } ${
          collapsed
            ? "w-[248px] lg:w-[72px]"
            : "w-[248px] lg:w-[232px]"
        }`}
      >
        {/* Marka */}
        <div className="relative flex h-14 shrink-0 items-center justify-between border-b border-slate-100 px-4">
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
              <span className="mt-0.5 block text-[10px] font-medium tracking-[0.13em] text-slate-500">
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
            className={`hidden bg-white ${collapsed ? "absolute -right-3 border border-slate-200 shadow-sm" : ""} size-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 lg:flex`}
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
            ref={dismiss}
            aria-label="Menüyü kapat"
            className="flex size-8 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 lg:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Mağaza bilgisi */}
        <div className="px-3 pb-2 pt-3">
          <div
            data-ui-store
            className={`flex min-h-[43px] items-center gap-2.5 rounded-lg border border-slate-100 bg-slate-50/80 px-2.5 ${
              collapsed ? "lg:justify-center lg:px-0" : ""
            }`}
            title={collapsed ? user.storeName : undefined}
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700">
              <Package size={15} strokeWidth={1.9} aria-hidden="true" />
            </span>
            <span className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
              <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500">
                Aktif mağaza
              </span>
              <span className="mt-0.5 block truncate text-[11px] font-semibold text-slate-700">
                {user.storeName}
              </span>
            </span>
          </div>
        </div>

        {/* Navigasyon */}
        <nav className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-2.5 py-2">
          {visibleSections.map((section) => (
            <section key={section.label}>
              <h2
                className={`mb-1.5 px-2 text-[10px] font-semibold tracking-[0.14em] text-slate-500 ${
                  collapsed ? "lg:hidden" : ""
                }`}
              >
                {section.label}
              </h2>

              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeItem?.href === item.href;

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        data-ui-active={active ? "true" : undefined}
                        aria-label={collapsed ? item.label : undefined}
                        title={collapsed ? item.label : undefined}
                        onClick={() => setMobileOpen(false)}
                        className={`group relative flex h-11 lg:h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                          active
                            ? "bg-brand-100 font-semibold text-brand-800 dark:bg-emerald-950 dark:text-emerald-100"
                            : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                        } ${
                          collapsed ? "lg:justify-center lg:px-0" : ""
                        }`}
                      >
                        <Icon
                          size={16}
                          strokeWidth={active ? 2 : 1.8}
                          className={`shrink-0 transition-colors ${
                            active
                              ? "text-current"
                              : "text-current opacity-80 group-hover:opacity-100"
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
              <span className="mt-0.5 block truncate text-[10px] text-slate-500">
                {roleLabel(user.role)}
              </span>
            </span>
          </div>
        </div>
      </aside>

      {/* Ana çalışma alanı */}
      <div inert={mobileOpen} className="min-w-0 flex-1">
        <header data-ui-topbar className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-3 border-b border-slate-200/70 bg-card/95 px-3 backdrop-blur-md sm:px-5 lg:px-7">
          {/* Masaüstü sayfa yolu */}
          <div className="hidden min-w-0 flex-1 items-center lg:flex">
            <nav aria-label="Sayfa konumu">
              <ol className="flex min-w-0 items-center gap-2 text-xs">
                <li>
                  <Link
                    href="/"
                    className="text-slate-500 transition-colors hover:text-emerald-700"
                  >
                    {pathname === "/" ? "Gösterge paneli" : "Genel bakış"}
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
              ref={trigger}
              aria-label="Navigasyon menüsünü aç"
              aria-controls="app-navigation"
              aria-expanded={mobileOpen}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={18} aria-hidden="true" />
            </button>

            <span className="truncate text-xs font-semibold text-slate-700">
              {childLabel ?? activeItem?.label ?? user.storeName}
            </span>
          </div>

          {/* Hızlı arama ve tema */}
          <div className="flex shrink-0 items-center gap-2">
            <QuickNavigation
              items={visibleItems}
              searchRecords={user.role !== "CASHIER"}
            />
            <ThemeToggle />
            <button
              type="button"
              popoverTarget="shell-profile"
              aria-label={`Profil menüsü: ${initials || "AB"}`}
              className="flex size-9 items-center justify-center rounded-full bg-emerald-50 text-xs font-bold text-emerald-800 ring-1 ring-emerald-200 focus-visible:outline-emerald-600"
            >
              {initials || "AB"}
            </button>
            <div
              id="shell-profile"
              popover="auto"
              className="fixed inset-auto right-3 top-14 m-0 w-60 max-w-[94vw] rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-800 shadow-lg lg:right-7"
            >
              <p className="break-words font-semibold">{user.name}</p>
              <p className="mb-3 break-words text-xs text-slate-600">
                {roleLabel(user.role)} · {user.storeName}
              </p>
              <LogoutButton />
            </div>
          </div>
        </header>

        <div id="workspace-content" tabIndex={-1} className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
