"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Search, X, type LucideIcon } from "lucide-react";

type QuickNavigationItem = {
  label: string;
  href: string;
  icon: LucideIcon;
};

type ProductSearchResult = {
  id: string;
  name: string;
  stock: string;
  active: boolean;
};

type CustomerSearchResult = {
  id: string;
  name: string;
};

export default function QuickNavigation({
  items,
  searchRecords,
}: Readonly<{ items: QuickNavigationItem[]; searchRecords: boolean }>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<ProductSearchResult[]>([]);
  const [customers, setCustomers] = useState<CustomerSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("tr-TR");
    return normalizedQuery
      ? items.filter((item) =>
          item.label.toLocaleLowerCase("tr-TR").includes(normalizedQuery),
        )
      : items;
  }, [items, query]);

  useEffect(() => {
    const normalizedQuery = query.trim();
    if (!open || !searchRecords || normalizedQuery.length < 2) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError("");

      try {
        const encodedQuery = encodeURIComponent(normalizedQuery);
        const [productResponse, customerResponse] = await Promise.all([
          fetch(`/api/products/search?q=${encodedQuery}`, {
            signal: controller.signal,
          }),
          fetch(`/api/customers/search?q=${encodedQuery}`, {
            signal: controller.signal,
          }),
        ]);
        if (!productResponse.ok || !customerResponse.ok) {
          throw new Error("Search request failed.");
        }

        const [productData, customerData] = await Promise.all([
          productResponse.json() as Promise<{
            products: ProductSearchResult[];
          }>,
          customerResponse.json() as Promise<{
            customers: CustomerSearchResult[];
          }>,
        ]);
        if (controller.signal.aborted) return;
        setProducts(productData.products);
        setCustomers(customerData.customers);
      } catch {
        if (!controller.signal.aborted) {
          setProducts([]);
          setCustomers([]);
          setSearchError("Arama sonuçları yüklenemedi. Tekrar deneyin.");
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, searchRecords]);

  useEffect(() => {
    if (open) {
      if (!dialogRef.current?.open) dialogRef.current?.showModal();
      inputRef.current?.focus();
      return;
    }

    if (dialogRef.current?.open) dialogRef.current.close();
  }, [open]);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (dialogRef.current?.closest("[inert]")) return;
        event.preventDefault();
        if (dialogRef.current?.open) {
          inputRef.current?.select();
          return;
        }
        returnFocusRef.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        setQuery("");
        setProducts([]);
        setCustomers([]);
        setSearching(false);
        setSearchError("");
        setOpen(true);
      }
    }

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  function close() {
    setOpen(false);
  }

  function startSearch(event: React.MouseEvent<HTMLButtonElement>) {
    returnFocusRef.current = event.currentTarget;
    setQuery("");
    setProducts([]);
    setCustomers([]);
    setSearching(false);
    setSearchError("");
    setOpen(true);
  }

  return (
    <>
      <button
        type="button"
        aria-label="Sayfalar ve işlemler içinde ara"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+k Meta+k"
        onClick={startSearch}
        className="hidden h-9 w-64 items-center gap-2 rounded-lg border border-gray-200 px-3 text-left text-sm text-gray-500 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 lg:flex"
      >
        <Search size={16} aria-hidden="true" />
        <span className="flex-1">Sayfalar ve işlemler içinde ara</span>
        <kbd aria-hidden="true" className="rounded border border-gray-200 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">
          Ctrl K
        </kbd>
      </button>
      <button
        type="button"
        aria-label="Sayfalar ve işlemler içinde ara"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+k Meta+k"
        onClick={startSearch}
        className="flex size-10 items-center justify-center rounded-lg border border-gray-200 text-gray-700 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 lg:hidden"
      >
        <Search size={18} aria-hidden="true" />
      </button>

      <dialog
        ref={dialogRef}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          const down = event.key === "ArrowDown";
          const enter = event.key === "Enter" && event.target === inputRef.current;
          if (!down && !enter && event.key !== "ArrowUp") return;
          const links = Array.from(event.currentTarget.querySelectorAll("a"));
          if (!links.length) return;
          event.preventDefault();
          if (enter) {
            links[0].click();
            return;
          }
          const index = links.findIndex((link) => link === event.target);
          const next = index < 0 && !down ? -1 : index + (down ? 1 : -1);
          links[(next + links.length) % links.length].focus();
        }}
        aria-label="Hızlı gezinme"
        onClose={() => {
          setOpen(false);
          returnFocusRef.current?.focus();
          returnFocusRef.current = null;
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) close();
        }}
        className="fixed inset-0 m-0 h-full max-h-full w-full max-w-none bg-transparent p-4 backdrop:bg-slate-950/50 sm:p-8"
      >
        <div className="mx-auto mt-[5dvh] flex max-h-[80dvh] max-w-xl flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl">
          <div className="flex h-14 shrink-0 items-center focus-within:ring-2 focus-within:ring-inset focus-within:ring-emerald-600 gap-3 border-b border-gray-200 px-4">
            <Search
              size={18}
              className="shrink-0 text-gray-500"
              aria-hidden="true"
            />
            <label htmlFor="quick-navigation-search" className="sr-only">
              Sayfalar ve işlemler içinde ara
            </label>
            <input
              ref={inputRef}
              id="quick-navigation-search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setProducts([]);
                setCustomers([]);
                setSearching(searchRecords && event.target.value.trim().length >= 2);
                setSearchError("");
              }}
              placeholder="Sayfa veya işlem ara..."
              className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-gray-400"
            />
            <button
              type="button"
              aria-label="Aramayı kapat"
              onClick={close}
              className="flex size-8 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <X size={17} aria-hidden="true" />
            </button>
          </div>

          <div className="min-h-0 overflow-y-auto overscroll-contain">
            {searching && (
              <p role="status" className="px-4 pt-3 text-xs text-gray-500">
                Aranıyor...
              </p>
            )}
            {searchError && (
              <p role="alert" className="px-4 pt-3 text-sm text-rose-700">
                {searchError}
              </p>
            )}

            {filteredItems.length > 0 && (
              <ul className="p-2">
                {filteredItems.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={close}
                      className="flex min-h-11 sm:min-h-9 items-center rounded-lg px-3 text-sm text-gray-700 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      <item.icon size={16} aria-hidden="true" className="mr-3 text-emerald-700" />
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {products.length > 0 && (
              <section aria-label="Ürün sonuçları" className="border-t border-gray-100 p-2">
                <h2 className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Ürünler
                </h2>
                <ul>
                  {products.map((product) => (
                    <li key={product.id}>
                      <Link
                        href={`/products/${product.id}`}
                        onClick={close}
                        className="flex min-h-11 sm:min-h-9 items-center justify-between gap-3 rounded-lg px-3 text-sm text-gray-700 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        <span className="min-w-0 truncate">
                          {product.name}
                          {!product.active && (
                            <span className="ml-2 text-xs text-gray-500">
                              Pasif
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-xs text-gray-500">
                          Stok: {product.stock}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {customers.length > 0 && (
              <section aria-label="Müşteri sonuçları" className="border-t border-gray-100 p-2">
                <h2 className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Müşteriler
                </h2>
                <ul>
                  {customers.map((customer) => (
                    <li key={customer.id}>
                      <Link
                        href={`/customers/${customer.id}`}
                        onClick={close}
                        className="flex min-h-11 sm:min-h-9 items-center rounded-lg px-3 text-sm text-gray-700 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        {customer.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {query.trim().length > 0 &&
              !searching &&
              !searchError &&
              filteredItems.length === 0 &&
              products.length === 0 &&
              customers.length === 0 && (
                <p role="status" className="p-8 text-center text-sm text-gray-500">
                  {searchRecords
                    ? "Eşleşen kayıt bulunamadı."
                    : "Eşleşen sayfa veya işlem bulunamadı."}
                </p>
              )}

          </div>
          <p className="hidden shrink-0 sm:block border-t border-gray-100 px-4 py-2 text-xs text-gray-500">
            ↑ ↓ Seç · Enter Aç · Esc Kapat
          </p>
        </div>
      </dialog>
    </>
  );
}
