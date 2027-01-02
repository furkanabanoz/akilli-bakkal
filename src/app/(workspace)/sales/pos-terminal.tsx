
"use client";

import {
  useMemo,
  useState,
  useRef,
  useEffect,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
  type CSSProperties,
} from "react";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { liveQuery } from "dexie";

import {
  Barcode,
  CheckCircle2,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
  Package,
  ScanLine,
  LayoutGrid,
  GripVertical,
  X,
  Banknote,
  CreditCard,
  AlertCircle,
  UserRound,
} from "lucide-react";

import { completeSale } from "./actions";
import { useOfflineCatalog } from "@/lib/offline/use-offline-catalog";
import { useOfflineSync } from "@/lib/offline/use-offline-sync";
import Decimal from "decimal.js";
import { packageBaseQuantity } from "@/lib/packaging";
import { recordLocalSale } from "@/lib/offline/local-sales";
import { calculateSaleTotals } from "@/lib/sale-calculator";
import { distributeMixedPayment, normalizeMixedInput, type MixedSplitMode } from "@/lib/mixed-payment";
import { cashSuggestions, cashDifference } from "@/lib/pos-cash";
import PosFavoritesPanel from "./pos-favorites-panel";
import PosCustomerDebt from "./pos-customer-debt";
import PosCollection from "./pos-collection";
import { assertPreparedPosSession, isCurrentPosUser, subscribePosSession } from "@/lib/offline/recovery-session";
import { retryOfflineSale } from "@/lib/offline/queue";
import type { OfflineProduct } from "@/lib/offline/catalog-types";
import { queueReservationKey, queueReservationsFromKey } from "@/lib/offline/queue-reservations";
import { createPosCatalogSearch } from "@/lib/pos-catalog-search";
import { DEFAULT_POS_CART_WIDTH, MIN_POS_CART_WIDTH, MAX_POS_CART_WIDTH, clampPosCartWidth, parsePosCartWidth, posCartWidthFromPointer } from "@/lib/pos-panel-width";
import { markCheckoutPhase } from "@/lib/pos-checkout-timing";
import { useSaleDrafts } from "@/lib/offline/use-sale-drafts";
import { isEmptyDraft, type DraftContent, type SaleDraft } from "@/lib/offline/sale-drafts";
import { draftReservationKey, draftReservationsFromKey } from "@/lib/offline/draft-reservations";
import {
  claimOnlineCheckout,
  readOnlineCheckout,
  updateOnlineCheckout,
} from "@/lib/offline/online-checkout";

type ProductUnit =
  | "PIECE"
  | "KG"
  | "GRAM"
  | "LITER"
  | "METER";

type Product = {
  allBarcodes?: string[];
  packageBarcodes?: import("@/lib/product-barcodes").PackageBarcode[];
  id: string;
  name: string;
  price: number;
  stock: number;
  barcode: string;
  category: string;
  unit: ProductUnit;
  vatRate: number;
};

type CartItem = {
  productId: string;
  quantity: number;
};

type CustomerOption = {
  id: string;
  name: string;
};

type BarkodOkuItem = {
  barcode: string;
  text?: string;
  priceCount?: number;
};

type NekacaSearchItem = {
  id: number;
  name: string;
  brand?: string;
  price: {
    min: number;
    currency: string;
    offer_count: number;
    checked_at: string;
  };
  url: string;
};

const liraFormatter = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const quantityFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });
const currency = (value: number) => liraFormatter.format(value);

const unitLabels: Record<ProductUnit, string> = {
  PIECE: "adet",
  KG: "kg",
  GRAM: "gram",
  LITER: "litre",
  METER: "metre",
};

function formatQuantity(value: number) {
  return quantityFormatter.format(value);
}

function getQuantityStep(unit: ProductUnit) {
  return unit === "PIECE" ? 1 : 0.001;
}

function calculateVatIncluded(gross: number, rate: number) {
  if (rate <= 0) return 0;

  return gross - gross / (1 + rate / 100);
}

function parseMoneyCents(value: string) {
  const normalized = value.trim().replace(",", ".");
  if (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function subscribeToBrowserConnection(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

const EMPTY_FAVORITES: string[] = [];
const EMPTY_SERVER_PRODUCTS: Product[] = [];
const EMPTY_OFFLINE_PRODUCTS: OfflineProduct[] = [];
type PosProps = { products: Product[]; storeId: string; userId: string;
  favoriteIds?: string[]; favoritesAvailable?: boolean; canManageFavorites?: boolean; canCollect?: boolean;
  onFavoritesSaved?: (ids: string[]) => void;
  cardTerminal?: import("@/lib/card-terminal").CardTerminalConfiguration | null;
  offlineShell?: boolean; onReturnOnline?: () => void };

export default function PosTerminal(props: PosProps) {
  const drafts = useSaleDrafts(props.storeId, props.userId);
  const flushDrafts = drafts.flush;
  const canNavigate = drafts.canNavigate;
  const onlineTransition = props.onReturnOnline;
  const [sessionLocked, setSessionLocked] = useState(false);
  // A device session starts with a receipt-first view; opening the catalog is
  // retained across baskets and completed sales, but not a full page reload.
  const [catalogOpen, setCatalogOpen] = useState(false);
  // Presentation preference only: no sale, catalog or financial data in storage.
  const widthKey = `akilli-bakkal:pos-cart-width:v1:${props.storeId}:${props.userId}`;
  const [widthPreference, setWidthPreference] = useState<{ key: string; width: number } | null>(null);
  const cartWidth = widthPreference?.key === widthKey ? widthPreference.width : DEFAULT_POS_CART_WIDTH;
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      let width = DEFAULT_POS_CART_WIDTH;
      try { width = parsePosCartWidth(window.localStorage.getItem(widthKey)); } catch { /* Storage may be unavailable. */ }
      if (active) setWidthPreference(current => current?.key === widthKey ? current : { key: widthKey, width });
    });
    return () => { active = false; };
  }, [widthKey]);
  function resizeCart(width: number, persist: boolean) {
    const value = clampPosCartWidth(width);
    setWidthPreference({ key: widthKey, width: value });
    if (persist) {
      try { window.localStorage.setItem(widthKey, String(value)); } catch { /* In-memory sizing still works. */ }
    }
  }
  const returningOnline = useRef(false);
  useEffect(() => subscribePosSession(() => {
    void isCurrentPosUser(props.storeId, props.userId).then((valid) => {
      if (!valid) setSessionLocked(true);
    }).catch(() => setSessionLocked(true));
  }), [props.storeId, props.userId]);
  const returnOnline = useMemo(() => async () => {
    if (returningOnline.current || !onlineTransition) return;
    try { await flushDrafts(); if (!canNavigate()) return; returningOnline.current = true; onlineTransition(); }
    catch { /* Never navigate away before the current drafts are durable. */ }
  }, [flushDrafts, onlineTransition, canNavigate]);
  const [favoriteOverride, setFavoriteOverride] = useState<{ source: string; ids: string[] } | null>(null);
  const favoriteSource = props.storeId + JSON.stringify(props.favoriteIds ?? []);
  const workspace = drafts.workspace?.storeId === props.storeId && drafts.workspace.userId === props.userId
    ? drafts.workspace : null;
  const [lastCompleted, setLastCompleted] = useState<{ saleId?: string; text: string } | null>(null);
  const [checkoutCooldown, setCheckoutCooldown] = useState(false);
  useEffect(() => {
    if (!lastCompleted) return;
    const timer = window.setTimeout(() => setCheckoutCooldown(false), 400);
    return () => window.clearTimeout(timer);
  }, [lastCompleted]);
  const removeDraft = drafts.remove;
  const completed = useMemo(() => async (id: string, saleId?: string) => {
    setCheckoutCooldown(true);
    await removeDraft(id, true);
    setLastCompleted({ saleId, text: saleId ? `Satış tamamlandı · No: ${saleId}` : "Offline satış kalıcı kuyruğa kaydedildi. Aktarılmayı bekliyor." });
  }, [removeDraft]);
  const active = workspace?.drafts.find((draft) => draft.id === workspace.activeId);
  // Updating the active draft clones the workspace. Its reference alone cannot
  // tell us whether any other draft's reservation actually changed.
  const reservationKey = draftReservationKey(workspace?.drafts ?? [], active?.id);
  const reservations = useMemo(() => draftReservationsFromKey(reservationKey), [reservationKey]);
  const { add, select } = drafts;
  useEffect(() => {
    function shortcuts(event: globalThis.KeyboardEvent) {
      if (!event.ctrlKey || !event.altKey || event.metaKey || event.shiftKey || !workspace) return;
      if (event.code === "KeyN" || event.code === "KeyH") {
        event.preventDefault(); add(event.code === "KeyH");
      } else if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
        event.preventDefault();
        const index = workspace.drafts.findIndex((draft) => draft.id === workspace.activeId);
        const offset = event.code === "ArrowRight" ? 1 : -1;
        select(workspace.drafts[(index + offset + workspace.drafts.length) % workspace.drafts.length].id);
      }
    }
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [workspace, add, select]);
  if (sessionLocked) return <p role="alert" className="rounded border p-4">Oturum değişti veya çıkış yapıldı. Sepetler ve bekleyen satışlar korundu. <Link href="/sales">Güncel kullanıcıyla satış ekranını aç</Link></p>;
  if (!workspace || !active) return <p role="status">{drafts.error || "Sepetler yükleniyor…"}</p>;
  const locked = workspace.drafts.some((draft) => draft.status === "SUBMITTING");
  function summary(draft: SaleDraft) {
    try {
      const totals = calculateSaleTotals(draft.items.map((item) => ({ ...item,
        unitPrice: String(draft.prices[item.productId]?.price ?? props.products.find((p) => p.id === item.productId)?.price ?? 0),
      })), draft.discountInput.trim().replace(",", "."));
      return currency(Number(totals.total));
    } catch { return draft.items.length ? "—" : currency(0); }
  }
  return <>
    {lastCompleted && <p role="status" className="mb-2 rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900">
      {lastCompleted.text} {lastCompleted.saleId && <Link className="underline" href={`/sales/history/${lastCompleted.saleId}`}>Satış fişini aç</Link>}
    </p>}
    <section aria-label="Satış sepetleri" className="mb-2 space-y-2 rounded-xl border border-gray-200 bg-white p-2 dark:border-gray-700 dark:bg-gray-900">
      <div className="flex items-center gap-2">
        <div role="group" aria-label="Açık satışlar" className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
          {workspace.drafts.map((draft) => <div key={draft.id} className="flex shrink-0 items-center rounded-lg border border-gray-200 dark:border-gray-700">
            <button type="button" aria-pressed={draft.id === active.id} disabled={locked || !!drafts.error}
              onClick={() => drafts.select(draft.id)}
              className={`min-h-11 min-w-28 max-w-56 rounded-lg [overflow-wrap:anywhere] px-2 py-1 text-left text-xs ${draft.id === active.id ? "ring-2 ring-inset ring-emerald-600 bg-emerald-100 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100" : "text-gray-700 dark:text-gray-200"}`}>
              <span className="block font-semibold">{draft.name} · {summary(draft)}</span>
              <span>{draft.items.reduce((sum, item) => new Decimal(sum).add(item.quantity).toNumber(), 0)} adet · {draft.status === "UNCERTAIN" ? "Doğrulama bekliyor" : draft.id === active.id ? "Aktif" : "Bekliyor"}</span>
              {draft.customer && <span className="block max-w-48 truncate">{draft.customer.name}</span>}
            </button>
            <button type="button" aria-label={`${draft.name} sepetini kapat`} className="min-h-11 min-w-11 rounded-lg text-gray-600 hover:bg-red-50 hover:text-red-700 dark:text-gray-300" disabled={locked || draft.status === "UNCERTAIN" || !!drafts.error}
              onClick={() => { if (isEmptyDraft(draft) || window.confirm(`${draft.name} sepetini kapatıp içeriğini silmek istiyor musunuz?`)) void drafts.remove(draft.id).catch(() => undefined); }}>×</button>
          </div>)}
        </div>
        <button type="button" aria-label="Yeni satış sekmesi" title="Ctrl+Alt+N" disabled={locked || !!drafts.error || (workspace.drafts.length >= 10 && !workspace.drafts.some(isEmptyDraft))}
          className="min-h-11 min-w-11 rounded-lg border border-gray-200 text-lg dark:text-white" onClick={() => drafts.add()}>+</button>
        <button type="button" disabled={locked || !!drafts.error || !active.items.length || active.status === "UNCERTAIN" || (workspace.drafts.length >= 10 && !workspace.drafts.some(isEmptyDraft))}
          title="Ctrl+Alt+H" className="min-h-11 shrink-0 rounded-lg disabled:opacity-50 border border-gray-200 px-3 text-xs dark:text-white" onClick={() => drafts.add(true)}>Satışı beklet</button>
      </div>
      <details className="text-xs text-muted-foreground">
        <summary className="active:opacity-75 cursor-pointer py-1 font-medium">Sepet adı ve notu · {workspace.drafts.filter((draft) => draft.id !== active.id && draft.items.length).length} bekleyen</summary>
        <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <input aria-label="Satış adı" maxLength={60} value={active.name} disabled={locked || active.status === "UNCERTAIN" || !!drafts.error}
          onChange={(event) => drafts.annotate(active.id, { name: event.target.value })} className="min-h-10 min-w-0 flex-1 rounded-lg border border-gray-200 bg-transparent px-2 py-1 sm:max-w-48" />
        <input aria-label="Satış notu" placeholder="Yerel sepet notu" maxLength={500} value={active.note} disabled={locked || active.status === "UNCERTAIN" || !!drafts.error}
          onChange={(event) => drafts.annotate(active.id, { note: event.target.value })} className="min-h-10 min-w-0 flex-auto rounded-lg border border-gray-200 bg-transparent px-2 py-1" />
        </div>
      </details>
      {drafts.error && <p role="alert" className="text-sm text-red-600">{drafts.error}</p>}
    </section>
    <fieldset disabled={!!drafts.error} className="min-w-0 [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-[-3px] [&_button:focus-visible]:outline-current">
      <PosTerminalView key={active.id} {...props} favoriteIds={favoriteOverride?.source === favoriteSource ? favoriteOverride.ids : props.favoriteIds}
        onFavoritesSaved={(ids) => setFavoriteOverride({ source: favoriteSource, ids })}
        catalogOpen={catalogOpen} setCatalogOpen={setCatalogOpen} cartWidth={cartWidth} resizeCart={resizeCart} initialDraft={active} drafts={drafts} reservations={reservations} onCompleted={completed} checkoutCooldown={checkoutCooldown} onReturnOnline={returnOnline} />
    </fieldset>
  </>;
}

function PosTerminalView({
  products: serverProducts,
  storeId,
  userId,
  initialDraft,
  drafts,
  reservations,
  onCompleted,
  checkoutCooldown,
  catalogOpen,
  setCatalogOpen,
  cartWidth,
  resizeCart,
  favoriteIds = EMPTY_FAVORITES,
  favoritesAvailable = false,
  canManageFavorites = false,
  canCollect = false,
  cardTerminal = null,
  onFavoritesSaved,
  offlineShell = false,
  onReturnOnline,
}: PosProps & { initialDraft: SaleDraft; drafts: ReturnType<typeof useSaleDrafts>; reservations: Record<string, string>; onCompleted: (id: string, saleId?: string) => Promise<void>; checkoutCooldown: boolean; catalogOpen: boolean; setCatalogOpen: (open: boolean) => void; cartWidth: number; resizeCart: (width: number, persist: boolean) => void }) {
  const router = useRouter();
  const receiptPanelRef = useRef<HTMLElement>(null);
  const productPanelRef = useRef<HTMLElement>(null);
  const resizeDrag = useRef<{ pointerId: number; left: number; available: number; offset: number; width: number } | null>(null);
  function startResize(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    const receipt = receiptPanelRef.current?.getBoundingClientRect();
    const products = productPanelRef.current?.getBoundingClientRect();
    if (!receipt || !products || products.left <= receipt.left) return;
    const available = receipt.width + products.width;
    if (available <= 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeDrag.current = { pointerId: event.pointerId, left: receipt.left, available,
      offset: event.clientX - receipt.right, width: cartWidth };
  }
  function moveResize(event: PointerEvent<HTMLDivElement>) {
    const drag = resizeDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const width = posCartWidthFromPointer(event.clientX, drag.left, drag.available, drag.offset);
    if (drag.width !== width) { drag.width = width; resizeCart(width, false); }
  }
  function finishResize(event: PointerEvent<HTMLDivElement>) {
    const drag = resizeDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    resizeDrag.current = null;
    resizeCart(drag.width, true);
  }
  function resizeWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    let width: number;
    switch (event.key) {
      case "ArrowLeft": width = cartWidth - 5; break;
      case "ArrowRight": width = cartWidth + 5; break;
      case "Home": width = MIN_POS_CART_WIDTH; break;
      case "End": width = MAX_POS_CART_WIDTH; break;
      default: return;
    }
    event.preventDefault();
    resizeCart(width, true);
  }
  const [barcodelessOnly, setBarcodelessOnly] = useState(false);
  const [cartSearch, setCartSearch] = useState("");
  const highlightedRowRef = useRef<HTMLDivElement>(null);
  const [lastAddition, setLastAddition] = useState(initialDraft.undoBeforeLastAdd ?? null);
  const [highlightedProduct, setHighlightedProduct] = useState<string | null>(null);
  const [quantityProduct, setQuantityProduct] = useState<Product | null>(null);
  const [quickQuantity, setQuickQuantity] = useState("1");
  const [toolsModalOpen, setToolsModalOpen] = useState(false);
  const [balanceVersion, setBalanceVersion] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const [storageState, setStorageState] = useState("unknown");
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => !navigator.storage?.persisted ? "unsupported"
      : await navigator.storage.persisted() ? "persisted" : "available")
      .then((state) => { if (active) setStorageState(state); }).catch(() => { if (active) setStorageState("unsupported"); });
    return () => { active = false; };
  }, []);
  const quantityInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (quantityProduct) { quantityInputRef.current?.focus(); quantityInputRef.current?.select(); } }, [quantityProduct]);
  useEffect(() => {
    if (!highlightedProduct) return;
    // Yalnızca sepeti kaydır; barkod alanını ekrandan uzaklaştırma.
    const row = highlightedRowRef.current;
    const list = row?.parentElement;
    if (row && list) {
      const bounds = list.getBoundingClientRect();
      const item = row.getBoundingClientRect();
      if (item.top < bounds.top || item.height > bounds.height) {
        list.scrollTop += item.top - bounds.top;
      } else if (item.bottom > bounds.bottom) {
        list.scrollTop += item.bottom - bounds.bottom;
      }
    }
    const timer = setTimeout(() => setHighlightedProduct(null), 650);
    return () => clearTimeout(timer);
  }, [highlightedProduct]);
  useEffect(() => () => { void audio.current?.close().catch(() => undefined); }, []);
  function feedback(successful: boolean) {
    if (!soundEnabled) return;
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => undefined);
      const tone = audio.current.createOscillator(); const volume = audio.current.createGain();
      tone.frequency.value = successful ? 880 : 180; volume.gain.value = 0.035;
      tone.connect(volume); volume.connect(audio.current.destination);
      tone.start(); tone.stop(audio.current.currentTime + 0.08);
    } catch { /* Optional sound must never block a sale. */ }
  }
  const [priceSnapshots, setPriceSnapshots] = useState(initialDraft.prices);
  const browserOffline = useSyncExternalStore(
    subscribeToBrowserConnection,
    () => !navigator.onLine,
    () => false,
  );
  const [serverUnavailable, setServerUnavailable] = useState(false);
  const isOffline = offlineShell || browserOffline || serverUnavailable;
  const onlineHandoff = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    if (browserOffline) return;
    let active = true;
    let probing = false;
    const cleanup = new AbortController();

    async function checkServer() {
      if (probing) return;
      probing = true;
      try {
        const response = await fetch("/api/pos-health", {
          cache: "no-store",
          redirect: "manual",
          signal: AbortSignal.any([cleanup.signal, AbortSignal.timeout(3000)]),
        });
        if (active) {
          // Auth responses are reachable; never unlock offline checkout for them.
          const authResponse = response.status === 401 || response.status === 403 ||
            response.type === "opaqueredirect";
          setServerUnavailable(!authResponse &&
            (response.status !== 204 || response.headers.get("X-Pos-Health") !== "ready"));
          if (offlineShell && (authResponse || (response.status === 204 && response.headers.get("X-Pos-Health") === "ready"))) void onlineHandoff.current?.();
        }
      } catch {
        if (active) setServerUnavailable(true);
      } finally {
        probing = false;
      }
    }

    void checkServer();
    window.addEventListener("focus", checkServer);
    const interval = window.setInterval(checkServer, 5000);
    return () => {
      active = false;
      cleanup.abort();
      window.removeEventListener("focus", checkServer);
      window.clearInterval(interval);
    };
  }, [browserOffline, offlineShell, onReturnOnline]);

  const offlineCatalog = useOfflineCatalog(storeId, userId, !offlineShell);
  const offlineSync = useOfflineSync(
    offlineCatalog.scope,
    offlineCatalog.refreshCatalog,
  );
  const synchronizePending = offlineSync.synchronize;
  useEffect(() => {
    onlineHandoff.current = async () => { await synchronizePending(); onReturnOnline?.(); };
    return () => { onlineHandoff.current = null; };
  }, [synchronizePending, onReturnOnline]);
  const refreshedSyncAt = useRef<string | null>(null);
  useEffect(() => {
    if (!isOffline && offlineSync.lastSyncAt &&
      refreshedSyncAt.current !== offlineSync.lastSyncAt) {
      refreshedSyncAt.current = offlineSync.lastSyncAt;
      router.refresh();
    }
  }, [isOffline, offlineSync.lastSyncAt, router]);

  // The inactive catalog may refresh in the background. It must not invalidate
  // the active catalog, nor should identical queue polls rebuild product indexes.
  const onlineSource = isOffline ? EMPTY_SERVER_PRODUCTS : serverProducts;
  const offlineSource = isOffline ? offlineCatalog.products : EMPTY_OFFLINE_PRODUCTS;
  const queueKey = useMemo(() => queueReservationKey(offlineSync.operations, isOffline),
    [offlineSync.operations, isOffline]);
  const products = useMemo<Product[]>(() => {
    const queuedByProduct = queueReservationsFromKey(queueKey);
    const remaining = (id: string, stock: string | number) => {
      const reserved = reservations[id] ?? 0;
      const queued = queuedByProduct.get(id);
      if (!reserved && !queued) return Math.max(0, Number(stock));
      return Decimal.max(0, new Decimal(stock).sub(reserved).sub(queued ?? 0)).toNumber();
    };
    if (!isOffline) {
      return onlineSource.map((product) => {
        const stock = remaining(product.id, product.stock);
        return stock === product.stock ? product : { ...product, stock };
      });
    }
    return offlineSource.map((product) => ({
      id: product.id,
      name: product.name,
      price: Number(product.salePrice),
      stock: remaining(product.id, product.quantity),
      barcode: product.barcodes[0] ?? "",
      allBarcodes: product.barcodes,
      packageBarcodes: product.packageBarcodes ?? [],
      category: product.categoryName ?? "Kategorisiz",
      unit: product.unit as ProductUnit,
      vatRate: Number(product.vatRate),
    }));
  }, [isOffline, onlineSource, offlineSource, queueKey, reservations]);

  const [barkodOkuBarcode, setBarkodOkuBarcode] = useState("");
  const [barkodOkuItems, setBarkodOkuItems] = useState<BarkodOkuItem[]>([]);
  const [barkodOkuLoading, setBarkodOkuLoading] = useState(false);
  const [barkodOkuError, setBarkodOkuError] = useState("");

  const searchRef = useRef<HTMLInputElement>(null);
  const checkoutFormRef = useRef<HTMLFormElement>(null);

  // Barkod okuyucu değişkenleri.
  const barcodeBufferRef = useRef("");
  const barcodeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBarcodeTimeRef = useRef(0);
  const barcodeFastRef = useRef(true);
  const barcodeProcessingRef = useRef(false);
  const checkoutAttemptRef = useRef<{
    fingerprint: string;
    idempotencyKey: string;
  } | null>(initialDraft.attempt);

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Tümü");


  const [nekacaItems, setNekacaItems] = useState<NekacaSearchItem[]>([]);
  const [nekacaLoading, setNekacaLoading] = useState(false);
  const [nekacaQueriedQuery, setNekacaQueriedQuery] = useState("");
  const [nekacaError, setNekacaError] = useState("");

  const [cart, setCart] = useState<CartItem[]>(initialDraft.items);

  const [quantityInputs, setQuantityInputs] = useState<
    Record<string, string>
  >(initialDraft.quantityInputs);

  const [paymentMethod, setPaymentMethod] =
    useState<"CASH" | "CARD" | "CREDIT" | "MIXED">(initialDraft.paymentMethod);
  const [cashSplitInput, setCashSplitInput] = useState(initialDraft.cashSplitInput);
  const [cardSplitInput, setCardSplitInput] = useState(initialDraft.cardSplitInput);
  const [creditSplitInput, setCreditSplitInput] = useState(initialDraft.creditSplitInput);
  const [mixedSplitMode, setMixedSplitMode] = useState<MixedSplitMode>(initialDraft.mixedSplitMode ?? "CARD");
  const [customerQuery, setCustomerQuery] = useState(initialDraft.customer?.name ?? "");
  const [customerResults, setCustomerResults] = useState<CustomerOption[]>([]);
  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerOption | null>(initialDraft.customer);
  const [customerSearchError, setCustomerSearchError] = useState("");
  const [discountInput, setDiscountInput] = useState(initialDraft.discountInput);
  const [campaignQuote, setCampaignQuote] = useState<DraftContent["campaignQuote"]>(initialDraft.campaignQuote ?? null);
  const [cashReceivedInput, setCashReceivedInput] = useState(initialDraft.cashReceivedInput);
  const [receiptSaleId, setReceiptSaleId] = useState("");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [requestBusy, setBusy] = useState(false);
  const busy = requestBusy || initialDraft.status === "UNCERTAIN" || toolsModalOpen;
  const checkoutInFlight = useRef(false);
  const [unconfirmedSale, setUnconfirmedSale] =
    useState<Parameters<typeof completeSale> | null>(null);
  const [scannerFocused, setScannerFocused] = useState(false);
  const [showPos, setShowPos] = useState(false);
  const [foreignCheckout, setForeignCheckout] = useState(false);
  const { updateContent, stage, settle } = drafts;
  const content = useMemo<DraftContent>(() => ({ items: cart, prices: priceSnapshots,
    quantityInputs, paymentMethod, cashSplitInput, cardSplitInput, creditSplitInput, mixedSplitMode,
    customer: selectedCustomer, discountInput, cashReceivedInput, undoBeforeLastAdd: lastAddition, campaignQuote,
  }), [cart, priceSnapshots, quantityInputs, paymentMethod, cashSplitInput, cardSplitInput,
    creditSplitInput, mixedSplitMode, selectedCustomer, discountInput, cashReceivedInput, lastAddition, campaignQuote]);
  useEffect(() => { updateContent(initialDraft.id, content); }, [initialDraft.id, content, updateContent]);

  useEffect(() => {
    const subscription = liveQuery(() => readOnlineCheckout([storeId, userId])).subscribe({
      next: (checkout) => {
        const owned = checkout?.args[0] === (checkoutAttemptRef.current?.idempotencyKey ?? initialDraft.operationId);
        setUnconfirmedSale(owned ? checkout!.args : null);
        setForeignCheckout(!!checkout && !owned);
      },
      error: () => setError("Bekleyen satış kaydı okunamadı. Yerel depolamayı kontrol edin."),
    });
    return () => subscription.unsubscribe();
  }, [storeId, userId, initialDraft.operationId]);

  useEffect(() => {
    if (!unconfirmedSale) return;
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [unconfirmedSale]);

  const { productsById, productsByBarcode, categoryCounts } = useMemo(() => {
    const productsById = new Map<string, Product>();
    const productsByBarcode = new Map<string, Product>();
    const categoryCounts = new Map<string, number>();
    for (const product of products) {
      productsById.set(product.id, product);
      categoryCounts.set(product.category, (categoryCounts.get(product.category) ?? 0) + 1);
      const barcodes = [product.barcode.trim(), ...product.allBarcodes ?? [],
        ...(product.packageBarcodes ?? []).map(pack => pack.barcode)];
      for (const barcode of barcodes) {
        if (barcode && !productsByBarcode.has(barcode)) productsByBarcode.set(barcode, product);
      }
    }
    return { productsById, productsByBarcode, categoryCounts };
  }, [products]);

  // Kategorileri otomatik oluştur.
  const categories = useMemo(
    () => [
      "Tümü",
      ...Array.from(
        new Set(
          products
            .map((p) => p.category.trim())
            .filter((c) => c && c !== "Kategorisiz"),
        ),
      ).sort((a, b) => a.localeCompare(b, "tr")),
      ...(products.some((p) => p.category === "Kategorisiz")
        ? ["Kategorisiz"]
        : []),
    ],
    [products],
  );

  useEffect(() => {
    const term = query.trim();
    if (catalogOpen || term.length < 2 || /^\d+$/.test(term) || productsByBarcode.has(term)) return;
    const timer = window.setTimeout(() => setCatalogOpen(true), 250);
    return () => window.clearTimeout(timer);
  }, [query, catalogOpen, productsByBarcode, setCatalogOpen]);

  // Reuse localized searchable strings across keystrokes in this catalog.
  const searchCatalog = useMemo(() => createPosCatalogSearch(products), [products]);
  const filteredProducts = useMemo(() => searchCatalog(query, category, barcodelessOnly),
    [searchCatalog, query, category, barcodelessOnly]);

  // Keep the entire local catalog searchable without mounting all its cards.
  const productPageSize = 60;
  const filterKey = JSON.stringify([query, category, barcodelessOnly]);
  const [productPage, setProductPage] = useState({ filterKey: "", index: 0 });
  const lastProductPage = Math.max(0, Math.ceil(filteredProducts.length / productPageSize) - 1);
  const productPageIndex = productPage.filterKey === filterKey ? Math.min(productPage.index, lastProductPage) : 0;
  const productStart = productPageIndex * productPageSize;
  const productEnd = Math.min(productStart + productPageSize, filteredProducts.length);

  // Sepet ürünlerinin detayları.
  const cartDetails = useMemo(
    () =>
      cart.flatMap((item) => {
        const product = productsById.get(item.productId);

        return product
          ? [{ ...product, ...priceSnapshots[item.productId], quantity: item.quantity }]
          : [];
      }),
    [cart, productsById, priceSnapshots],
  );

  // Toplam hesaplamaları.
  const cartFilter = cartSearch.trim().toLocaleLowerCase("tr-TR");
  const visibleCart = cartFilter
    ? cartDetails.filter((item) => item.name.toLocaleLowerCase("tr-TR").includes(cartFilter))
    : cartDetails;

  const total = cartDetails.reduce(
    (sum, item) => sum + Math.round(item.price * item.quantity * 100),
    0,
  ) / 100;

  const grossVat = cartDetails.reduce(
    (sum, item) =>
      sum +
      calculateVatIncluded(
        item.price * item.quantity,
        item.vatRate,
      ),
    0,
  );

  const discountValue = Number(discountInput.replace(",", "."));
  const campaignKey = JSON.stringify([initialDraft.id, cartDetails.map(item => [
    item.id, item.quantity, item.price, item.vatRate,
  ]), discountInput]);
  const currentCampaign = campaignQuote?.key === campaignKey ? campaignQuote : null;
  const displayedDiscount =
    currentCampaign ? Number(currentCampaign.discountTotal) :
    Number.isFinite(discountValue) && discountValue > 0
      ? Math.min(discountValue, total)
      : 0;
  const payableTotal =
    currentCampaign ? Number(currentCampaign.total) : Math.round(Math.max(0, total - displayedDiscount) * 100) / 100;
  const campaignVat = currentCampaign?.lines?.reduce((sum, line) => {
    const item = cartDetails.find(product => product.id === line.productId);
    if (!item) return sum;
    const rate = new Decimal(item.vatRate);
    return sum.plus(new Decimal(line.lineTotal).mul(rate).div(rate.plus(100)));
  }, new Decimal(0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const totalVat = campaignVat?.toNumber() ?? grossVat;
  const subtotal = campaignVat ? new Decimal(payableTotal).minus(campaignVat).toNumber() : total - grossVat;
  const mixedAllocation = distributeMixedPayment(payableTotal.toFixed(2), cashSplitInput,
    cardSplitInput, creditSplitInput, mixedSplitMode);
  const mixedCashCents = parseMoneyCents(mixedAllocation.cash);
  const mixedCardCents = parseMoneyCents(mixedAllocation.card);
  const mixedCreditCents = parseMoneyCents(mixedAllocation.credit);
  const mixedTotalCents =
    mixedCashCents === null || mixedCardCents === null || mixedCreditCents === null
      ? null
      : mixedCashCents + mixedCardCents + mixedCreditCents;
  const mixedPayableCents = Math.round(payableTotal * 100);
  const needsCreditCustomer =
    paymentMethod === "CREDIT" ||
    (paymentMethod === "MIXED" &&
      mixedCreditCents !== null &&
      mixedCreditCents > 0);
  const cashTenderCents =
    paymentMethod === "MIXED"
      ? mixedCashCents
      : paymentMethod === "CASH"
        ? mixedPayableCents
        : 0;
  const needsCashReceived =
    paymentMethod === "CASH" ||
    (paymentMethod === "MIXED" &&
      mixedCashCents !== null &&
      mixedCashCents > 0);
  const cashDue = new Decimal(cashTenderCents ?? 0).div(100).toFixed(2);
  const cashStatus = cashDifference(cashDue, cashReceivedInput);

  const totalQuantity = cart.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );

  // İlk açılışta barkod alanına odaklan.
  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  // POS klavye kısayolları: F2 ürün arama, Escape aramayı temizle.
  useEffect(() => {
    function handleGlobalShortcuts(event: globalThis.KeyboardEvent) {
      if (toolsModalOpen || quantityProduct) return;
      if (event.key === "F2" && !showPos) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }

      if (event.key === "F8" && !showPos) {
        event.preventDefault();
        checkoutFormRef.current?.requestSubmit();
      }

      if (event.key === "Escape" && !showPos) {
        setQuery("");
        setError("");
        resetBarcodeBuffer();
      }
    }

    window.addEventListener("keydown", handleGlobalShortcuts);
    return () => window.removeEventListener("keydown", handleGlobalShortcuts);
  }, [showPos, toolsModalOpen, quantityProduct]);



  useEffect(() => {
    const q = customerQuery.trim();

    if (!needsCreditCustomer || q.length < 2 || selectedCustomer) {
      return;
    }

    const normalizedQuery = q.toLocaleLowerCase("tr-TR");

    function searchLocalCustomers() {
      const matches = offlineCatalog.customers
        .filter((customer) =>
          customer.name
            .toLocaleLowerCase("tr-TR")
            .includes(normalizedQuery),
        )
        .slice(0, 20)
        .map((customer) => ({
          id: customer.id,
          name: customer.name,
        }));

      setCustomerResults(matches);
      setCustomerSearchError("");
    }

    if (isOffline) {
      searchLocalCustomers();
      return;
    }

    const controller = new AbortController();

    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/customers/search?q=${encodeURIComponent(q)}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        if (!response.ok) {
          throw new Error("customer search failed");
        }

        const data = (await response.json()) as {
          customers: CustomerOption[];
        };

        if (!controller.signal.aborted) {
          setCustomerResults(data.customers);
          setCustomerSearchError("");
        }
      } catch {
        if (!controller.signal.aborted) {
          setCustomerResults([]);
          setCustomerSearchError("Müşteri araması yapılamadı.");
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    customerQuery,
    needsCreditCustomer,
    selectedCustomer,
    offlineCatalog.customers,
    isOffline,
  ]);


  // Nekaça sorgusu yalnızca kullanıcı butona bastığında çalışır.
  async function searchNekaca() {
    const q = query.trim();

    if (q.length < 2 || nekacaLoading || nekacaQueriedQuery === q) {
      return;
    }

    setNekacaLoading(true);
    setNekacaItems([]);
    setNekacaError("");
    setNekacaQueriedQuery(q);

    try {
      const response = await fetch(
        `/api/nekaca/search?q=${encodeURIComponent(q)}`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Nekaça sorgusu başarısız.");
      }

      const items = Array.isArray(data.items) ? data.items : [];

setNekacaItems(items);

if (items.length === 0) {
  setNekacaError("Nekaça'da eşleşen ürün bulunamadı.");
}
    } catch (err) {
      setNekacaQueriedQuery("");
      setNekacaError(
        err instanceof Error ? err.message : "Nekaça bağlantı hatası."
      );
    } finally {
      setNekacaLoading(false);
    }
  }
  async function searchBarkodOku() {
  const barcode = barkodOkuBarcode.trim();

  if (!/^\d{8,14}$/.test(barcode) || barkodOkuLoading) {
    setBarkodOkuError("Geçerli bir barkod numarası girin.");
    return;
  }

  setBarkodOkuLoading(true);
  setBarkodOkuItems([]);
  setBarkodOkuError("");

  try {
    const response = await fetch(
      `/api/barkodoku/search?barcode=${encodeURIComponent(barcode)}`
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "BarkodOku sorgusu başarısız.");
    }

    const items = Array.isArray(data) ? data : [];

    setBarkodOkuItems(items);

    if (items.length === 0) {
      setBarkodOkuError("Bu barkodla eşleşen ürün bulunamadı.");
    } else if (!items.some((item) => item.text)) {
      setBarkodOkuError("Ürün adı bilgisi bulunamadı.");
    }
  } catch (error) {
    setBarkodOkuError(
      error instanceof Error ? error.message : "Bağlantı hatası."
    );
  } finally {
    setBarkodOkuLoading(false);
  }
}

  // Bekleyen barkod zamanlayıcısını temizle.
  useEffect(() => {
    return () => {
      if (barcodeTimerRef.current) {
        clearTimeout(barcodeTimerRef.current);
      }
    };
  }, []);

  // Barkod tamponunu sıfırla.
  function resetBarcodeBuffer() {
    barcodeBufferRef.current = "";
    lastBarcodeTimeRef.current = 0;
    barcodeFastRef.current = true;

    if (barcodeTimerRef.current) {
      clearTimeout(barcodeTimerRef.current);
      barcodeTimerRef.current = null;
    }
  }

  // Ürünü sepete ekle.
  function chooseProduct(product: Product) {
    if (busy) return;
    if (product.unit === "PIECE") addProduct(product);
    else { setQuantityProduct(product); setQuickQuantity("1"); }
  }

  function addProduct(product: Product, amount = getQuantityStep(product.unit)) {
    if (busy || unconfirmedSale || initialDraft.status === "UNCERTAIN") return false;

    setError("");
    setSuccess("");
    setReceiptSaleId("");

    if (product.stock <= 0) {
      setError(`${product.name}: Stokta ürün yok.`);
      feedback(false); return false;
    }

    const existing = cart.find(
      (item) => item.productId === product.id,
    );

    const step = amount;
    if (!Number.isFinite(step) || step <= 0 || step > 10000 || new Decimal(step).decimalPlaces() > 3 ||
      (product.unit === "PIECE" && !Number.isInteger(step))) { setError("Geçerli bir ürün miktarı girin."); feedback(false); return false; }

    const nextQuantity =
      new Decimal(existing?.quantity ?? 0).add(step).toNumber();

    if (nextQuantity > product.stock) {
      feedback(false);
      setError(`${product.name}: Stok miktarı yetersiz.`);
      return false;
    }

    setLastAddition({ items: structuredClone(cart), prices: structuredClone(priceSnapshots), quantityInputs: structuredClone(quantityInputs), productId: product.id, addedQuantity: step });
    setCartSearch("");
    setHighlightedProduct(product.id); feedback(true);
    setPriceSnapshots((current) => ({ ...current, [product.id]: current[product.id] ?? {
      price: product.price, vatRate: product.vatRate, name: product.name,
    } }));
    setCart((current) => {
      const found = current.some(
        (item) => item.productId === product.id,
      );

      if (found) {
        return current.map((item) =>
          item.productId === product.id
            ? { ...item, quantity: nextQuantity }
            : item,
        );
      }

      return [
        ...current,
        {
          productId: product.id,
          quantity: step,
        },
      ];
    });

    setQuantityInputs((current) => {
      const next = { ...current };
      delete next[product.id];
      return next;
    });

    setQuery("");

    searchRef.current?.focus();
    return true;
  }

  // Barkod okutma işlemi.
  function processBarcode(code: string) {
    const barcode = code.trim();

    if (!barcode || busy || quantityProduct) return;

    if (barcodeProcessingRef.current) return;

    barcodeProcessingRef.current = true;

    resetBarcodeBuffer();

    // Barkod okutulduğunda aramayı temizle.
    setQuery("");
    setError("");
    setSuccess("");

    const product = productsByBarcode.get(barcode);

    if (!product) {
      feedback(false);
      setError(`Barkod bulunamadı: ${barcode}`);
      barcodeProcessingRef.current = false;
      searchRef.current?.focus();
      return;
    }

    if (product.stock <= 0) {
      setError(`${product.name}: Stokta ürün yok.`);
      barcodeProcessingRef.current = false;
      searchRef.current?.focus();
      return;
    }

    const pack = product.packageBarcodes?.find(pack => pack.barcode === barcode);
    if (pack) {
      if (pack.baseUnitSnapshot !== product.unit) { setError("Ambalaj birimi değişmiş; kataloğu yenileyin."); feedback(false); }
      else {
        try { addProduct(product, packageBaseQuantity("1", pack.baseQuantity, product.unit).toNumber()); }
        catch { setError("Ambalaj miktarı geçersiz; kataloğu yenileyin."); feedback(false); }
      }
    } else chooseProduct(product);

    barcodeProcessingRef.current = false;

    searchRef.current?.focus();
  }

  // Enter göndermeyen barkod okuyucuyu algıla.
  function handleScannerCharacter(
    event: KeyboardEvent<HTMLInputElement>,
  ) {
    if (event.key.length !== 1) return;

    if (
      event.ctrlKey ||
      event.altKey ||
      event.metaKey
    ) {
      return;
    }

    const now = performance.now();

    const previous = lastBarcodeTimeRef.current;

    if (
      previous > 0 &&
      now - previous > 45
    ) {
      barcodeFastRef.current = false;
    }

    if (!barcodeBufferRef.current) {
      barcodeFastRef.current = true;
    }

    barcodeBufferRef.current += event.key;

    lastBarcodeTimeRef.current = now;

    if (barcodeTimerRef.current) {
      clearTimeout(barcodeTimerRef.current);
    }

    barcodeTimerRef.current = setTimeout(() => {
      const scannedCode = barcodeBufferRef.current;

      const isFastInput = barcodeFastRef.current;

      resetBarcodeBuffer();

      // En az 6 karakterlik hızlı giriş barkod olarak değerlendirilir.
      if (
        isFastInput &&
        scannedCode.length >= 6
      ) {
        processBarcode(scannedCode);
      }
    }, 100);
  }

  // Enter tuşu kontrolü.
  function handleSearchKeyDown(
    event: KeyboardEvent<HTMLInputElement>,
  ) {
    if (event.key === "Enter") {
      event.preventDefault();

      if (busy) return;

      const scannedCode = query.trim();

      if (!scannedCode) return;

      if (productsByBarcode.has(scannedCode)) {
        processBarcode(scannedCode);
        return;
      }

      // Manuel arama sonucu tek ürünse ekle.
      if (filteredProducts.length === 1) {
        resetBarcodeBuffer();
        chooseProduct(filteredProducts[0]);
        return;
      }

      resetBarcodeBuffer();
      setCatalogOpen(true);
      setError(
        filteredProducts.length === 0
          ? "Ürün veya barkod bulunamadı."
          : "Birden fazla ürün bulundu. Lütfen ürün seçin.",
      );

      return;
    }

    // Hızlı barkod girişlerini izle.
    handleScannerCharacter(event);
  }

  // Arama alanını temizle.
  function handleClearSearch() {
    resetBarcodeBuffer();

    setQuery("");
    setError("");

    searchRef.current?.focus();
  }

  // Sepet miktarını artır veya azalt.
  function changeQuantity(productId: string, delta: number) {
    if (busy) return;

    setError("");
    setSuccess("");

    const item = cart.find(
      (entry) => entry.productId === productId,
    );

    const product = products.find(
      (entry) => entry.id === productId,
    );

    if (!item || !product) return;

    const next =
      Math.round((item.quantity + delta) * 1000) / 1000;

    if (next <= 0) {
      removeProduct(productId);
      return;
    }

    if (next > product.stock) {
      setError(`${product.name}: Stok miktarı yetersiz.`);
      return;
    }

    if (
      product.unit === "PIECE" &&
      !Number.isInteger(next)
    ) {
      setError("Adet ürünlerinde küsurat kullanılamaz.");
      return;
    }

    setCart((current) =>
      current.map((entry) =>
        entry.productId === productId
          ? { ...entry, quantity: next }
          : entry,
      ),
    );

    setQuantityInputs((current) => ({
      ...current,
      [productId]: String(next),
    }));
  }

  // Miktarı elle güncelle.
  function updateQuantity(
    productId: string,
    value: string,
  ) {
    if (busy) return;

    setError("");

    setQuantityInputs((current) => ({
      ...current,
      [productId]: value,
    }));

    if (value.trim() === "") return;

    const quantity = Number(value.replace(",", "."));

    if (!Number.isFinite(quantity) || quantity <= 0) {
      return;
    }

    const product = products.find(
      (p) => p.id === productId,
    );

    if (!product) return;

    if (
      product.unit === "PIECE" &&
      !Number.isInteger(quantity)
    ) {
      setError("Adet ürünlerinde tam sayı girilmelidir.");
      return;
    }

    if (quantity > product.stock) {
      setError("Girilen miktar stoktan fazla.");
      return;
    }

    setCart((current) =>
      current.map((item) =>
        item.productId === productId
          ? { ...item, quantity }
          : item,
      ),
    );
  }

  // Miktar alanından çıkıldığında doğrula.
  function finalizeQuantityInput(productId: string) {
    const item = cart.find(
      (entry) => entry.productId === productId,
    );

    if (!item) return;

    const value = quantityInputs[productId];

    if (value === undefined || value.trim() === "") {
      setQuantityInputs((current) => ({
        ...current,
        [productId]: String(item.quantity),
      }));

      return;
    }

    const quantity = Number(value.replace(",", "."));

    const product = products.find(
      (p) => p.id === productId,
    );

    if (
      !product ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity > product.stock ||
      (product.unit === "PIECE" &&
        !Number.isInteger(quantity))
    ) {
      setQuantityInputs((current) => ({
        ...current,
        [productId]: String(item.quantity),
      }));

      return;
    }

    setQuantityInputs((current) => ({
      ...current,
      [productId]: String(quantity),
    }));
  }

  // Sepetten ürün kaldır.
  function removeProduct(productId: string) {
    if (busy) return;

    setCart((current) =>
      current.filter(
        (item) => item.productId !== productId,
      ),
    );

    setQuantityInputs((current) => {
      const next = { ...current };
      delete next[productId];
      return next;
    });

    setError("");
    setSuccess("");
  }

  // Sepeti temizle.
  function clearCart() {
    if (busy || unconfirmedSale) return;
    if (cart.length && !window.confirm("Dolu sepet temizlensin mi? Bu işlem yalnızca aktif sepeti etkiler.")) return;

    setCart([]);
    setLastAddition(null);
    setPriceSnapshots({});
    setQuantityInputs({});
    setError("");
    setSuccess("");
  }

  function getPaymentValidationError() {
    if (currentCampaign && currentCampaign.expiresAt <= Date.now()) {
      return "Kampanya artık doğrulanamıyor. Tekrar hesaplayın veya kampanyayı kaldırın.";
    }
    if (isOffline && paymentMethod !== "CASH" && paymentMethod !== "CREDIT") {
      return "Çevrimdışı satışta yalnızca Nakit veya Veresiye kullanılabilir.";
    }
    if (needsCreditCustomer && !selectedCustomer) {
      return "Veresiye satış için önce müşteri seçin.";
    }
    if (
      paymentMethod === "MIXED" &&
      (mixedTotalCents === null ||
        mixedTotalCents !== mixedPayableCents ||
        [mixedCashCents, mixedCardCents, mixedCreditCents].filter(
          (amount) => amount !== null && amount > 0,
        ).length < 2)
    ) {
      return "En az iki ödeme yöntemi seçin ve tutarların toplamını satış tutarına eşitleyin.";
    }
    if (needsCashReceived) {
      const receivedCents = parseMoneyCents(cashReceivedInput);
      if (
        receivedCents === null ||
        cashTenderCents === null ||
        receivedCents < cashTenderCents
      ) {
        return "Alınan nakit, nakit ödeme payından az olamaz.";
      }
    }
    return null;
  }

  async function fetchCampaignQuote() {
    setBusy(true);
    try {
      const response = await fetch("/api/sales/campaign-offer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: cart.map(item => ({ productId: item.productId, quantity: String(item.quantity) })),
          discount: discountInput.trim().replace(",", ".") || "0",
        }),
      });
      if (!response.ok) throw new Error();
      const quote = await response.json();
      if (!quote.applied?.length) {
        setCampaignQuote(null);
        setError("Sepete uygun kampanya bulunamadı.");
        return;
      }
      setCampaignQuote({ ...quote, key: campaignKey });
      setError("");
    } catch {
      setError("Kampanya hesaplanamadı.");
    } finally {
      setBusy(false);
    }
  }

  // Satışı tamamla.
  async function finalizeSale() {
    if (busy || checkoutCooldown || checkoutInFlight.current) return;
    if (foreignCheckout) { setError("Başka sepetteki belirsiz online satışı önce doğrulayın."); return; }

    if (unconfirmedSale) {
      await submitOnlineSale(unconfirmedSale);
      return;
    }

    setError("");
    setSuccess("");

    if (cart.length === 0) {
      setError("Önce sepete ürün ekleyin.");
      return;
    }
    const paymentError = getPaymentValidationError();
    if (paymentError) {
      setError(paymentError);
      return;
    }
    if (cart.some((item) => {
      const product = productsById.get(item.productId);
      return !product || new Decimal(item.quantity).gt(product.stock);
    })) {
      setError("Diğer sepetlerin rezervasyonları dahil kullanılabilir stok yetersiz.");
      return;
    }

    setBusy(true);

    try {
      const requestFingerprint = JSON.stringify({
        cart: [...cart]
          .map(({ productId, quantity }) => [productId, quantity])
          .sort(([left], [right]) =>
            String(left).localeCompare(String(right)),
          ),
        paymentMethod,
        customerId: needsCreditCustomer ? selectedCustomer?.id ?? null : null,
        discount: discountInput.trim().replace(",", "."),
        campaignToken: currentCampaign?.token,
        payments:
          paymentMethod === "MIXED"
            ? {
                cash: mixedAllocation.cash,
                card: mixedAllocation.card,
                credit: mixedAllocation.credit,
              }
            : null,
        cashReceived:
          needsCashReceived
            ? cashReceivedInput.trim().replace(",", ".")
            : null,
      });
      let checkoutAttempt = checkoutAttemptRef.current;
      if (checkoutAttempt?.fingerprint !== requestFingerprint) {
        checkoutAttempt = {
          fingerprint: requestFingerprint,
          idempotencyKey: checkoutAttempt ? crypto.randomUUID() : initialDraft.operationId,
        };
        checkoutAttemptRef.current = checkoutAttempt;
      }

      if (isOffline) {
        const scope = offlineCatalog.scope;
        const cashSession = offlineCatalog.cashSession;
        if (!scope || !offlineCatalog.isCatalogLoaded || !cashSession) {
          setError("Offline satış için bu oturumun ürün, müşteri ve açık kasa verileri önceden hazırlanmış olmalı.");
          return;
        }
        await assertPreparedPosSession(scope);
        const prices = cart.map((item) => {
          const product = offlineCatalog.products.find((product) => product.id === item.productId);
          if (!product) throw new Error("Ürün yerel katalogda bulunamadı.");
          const saved = priceSnapshots[product.id];
          return { productId: product.id, unitPrice: saved ? String(saved.price) : product.salePrice,
            vatRate: saved ? String(saved.vatRate) : product.vatRate };
        });
        const normalizedDiscount = discountInput.trim().replace(",", ".");
        const totals = calculateSaleTotals(cart.map((item, index) => ({
          ...item, unitPrice: prices[index].unitPrice,
          campaignDiscount: currentCampaign?.applied.find(discount => discount.productId === item.productId)?.discount,
        })), normalizedDiscount);
        updateContent(initialDraft.id, content);
        await stage(initialDraft.id, checkoutAttempt, "OFFLINE");
        const operation = await recordLocalSale(scope, {
          items: cart.map(({ productId, quantity }) => ({ productId, quantity })),
          paymentMethod,
          customerId: needsCreditCustomer ? selectedCustomer?.id : undefined,
          discountInput: normalizedDiscount,
          cashReceivedInput: needsCashReceived ? cashReceivedInput.trim().replace(",", ".") : "",
          financialSnapshot: { products: prices, subtotal: totals.subtotal,
            discountTotal: totals.discountTotal, total: totals.total,
            ...(currentCampaign ? { campaign: { token: currentCampaign.token,
              expiresAt: currentCampaign.expiresAt, discounts: currentCampaign.applied.map(({ productId, discount }) => ({ productId, discount })) } } : {}) },
        }, cashSession.id, checkoutAttempt.idempotencyKey);
        await onCompleted(initialDraft.id);
        setCart([]);
        setQuantityInputs({});
        checkoutAttemptRef.current = null;
        setDiscountInput("0");
        setCashReceivedInput("");
        setShowPos(false);
        setSuccess(`Offline satış güvenle kaydedildi. Aktarılmayı bekliyor · No: ${operation.id}`);
        await offlineSync.refresh();
        return;
      }

      const draftTotals = currentCampaign ?? calculateSaleTotals(cartDetails.map((item) => ({
        productId: item.id, quantity: item.quantity, unitPrice: String(item.price),
      })), discountInput.trim().replace(",", "."));
      await submitOnlineSale([
        checkoutAttempt.idempotencyKey,
        cart,
        paymentMethod,
        needsCreditCustomer ? selectedCustomer?.id : undefined,
        discountInput,
        needsCashReceived
          ? cashReceivedInput
          : "",
        paymentMethod === "MIXED"
          ? [
              { method: "CASH" as const, amount: mixedAllocation.cash },
              { method: "CARD" as const, amount: mixedAllocation.card },
              { method: "CREDIT" as const, amount: mixedAllocation.credit },
            ]
          : undefined,
        undefined,
        { products: cartDetails.map((item) => ({ productId: item.id,
            unitPrice: String(item.price), vatRate: String(item.vatRate) })),
          subtotal: draftTotals.subtotal, discountTotal: draftTotals.discountTotal, total: draftTotals.total },
        undefined,
        creditApproval.current === checkoutAttempt.fingerprint ? true : undefined,
        currentCampaign?.token,
        campaignLossApproval.current === checkoutAttempt.fingerprint ? true : undefined,
      ]);
    } catch (error) {
      settle(initialDraft.id, false);
      setError(error instanceof Error ? error.message : "Satış kaydedilemedi. Sepetiniz korundu.");
    } finally {
      setBusy(false);
      searchRef.current?.focus();
    }
  }

  const creditApproval = useRef<string | null>(null);
  const campaignLossApproval = useRef<string | null>(null);

  async function submitOnlineSale(args: Parameters<typeof completeSale>) {
    if (checkoutInFlight.current) return;
    if (isOffline) {
      setError("Satış sonucunu doğrulamak için bağlantının geri gelmesini bekleyin.");
      return;
    }

    markCheckoutPhase("start");
    checkoutInFlight.current = true;
    setBusy(true);
    setError("");
    const scope: [string, string] = [storeId, userId];
    const owner = crypto.randomUUID();
    let claimed = false;
    let heartbeat: number | undefined;
    try {
      if (initialDraft.status !== "UNCERTAIN") {
        updateContent(initialDraft.id, content);
        await stage(initialDraft.id, checkoutAttemptRef.current ?? {
          fingerprint: "RECOVERY", idempotencyKey: args[0],
        }, "ONLINE", args);
      }
      markCheckoutPhase("staged");
      const savedArgs = await claimOnlineCheckout(scope, args, owner);
      markCheckoutPhase("claimed");
      if (!savedArgs) {
        settle(initialDraft.id, true);
        setError("Bekleyen bir online satış var. Diğer sekmedeki işlem bittikten sonra sonucu doğrulayın.");
        return;
      }

      claimed = true;
      setUnconfirmedSale(savedArgs);
      heartbeat = window.setInterval(() => {
        void updateOnlineCheckout(scope, owner, "renew").catch(() => {
          setError("Satış kaydı yenilenemedi. Sonuç gelene kadar yeni satış başlatmayın.");
        });
      }, 15_000);
      const result = await completeSale(...savedArgs);
      markCheckoutPhase("server-result");
      if (!result.success) {
        if (result.code !== "SALE_SAVE_FAILED") {
          await updateOnlineCheckout(scope, owner, "finish");
          markCheckoutPhase("finished");
          setUnconfirmedSale(null);
          settle(initialDraft.id, false);
        } else {
          settle(initialDraft.id, true);
        }
        setError(result.error);
        if (result.code === "CUSTOMER_CREDIT_APPROVAL_REQUIRED" && canManageFavorites &&
          window.confirm("Bu satışın veresiye limitini aşmasını onaylıyor musunuz? Onaydan sonra satışı tekrar tamamlayın.")) {
          creditApproval.current = checkoutAttemptRef.current?.fingerprint ?? null;
        }
        if (result.code === "SALE_PRICE_CHANGED") router.refresh();
        if (result.code === "CAMPAIGN_LOSS_APPROVAL_REQUIRED" && canManageFavorites &&
          window.confirm("Kampanyalı satış maliyetin altında. Onaylıyor musunuz? Onaydan sonra satışı tekrar tamamlayın.")) {
          campaignLossApproval.current = checkoutAttemptRef.current?.fingerprint ?? null;
        }
        if (result.code?.startsWith("CAMPAIGN_OFFER_")) setCampaignQuote(null);
        return;
      }

      await updateOnlineCheckout(scope, owner, "finish");
      markCheckoutPhase("finished");
      setUnconfirmedSale(null);
      creditApproval.current = null;
      await onCompleted(initialDraft.id, result.saleId);
      markCheckoutPhase("draft-removed");
      setShowPos(false);

      setCart([]);
      setQuantityInputs({});
      checkoutAttemptRef.current = null;
      setDiscountInput("0");
      setCashReceivedInput("");

      setQuery("");
      setCategory("Tümü");

      setSuccess(
        `Satış tamamlandı. Tutar: ${currency(
          Number(result.total),
        )} · No: ${result.saleId}${result.creditLimitWarning ? " · Veresiye limiti aşıldı." : ""}${result.profitabilityWarning ? " · Bazı ürünlerde maliyet bilinmiyor veya kârlılık düşük." : ""}`,
      );
      setReceiptSaleId(result.saleId);

      router.refresh();
    } catch {
      settle(initialDraft.id, claimed);
      setError(claimed
        ? "Satışın sonucu alınamadı. Yeni satış açmadan aynı işlemi doğrulayın."
        : "Satış güvenli biçimde kaydedilemedi; sunucuya gönderilmedi.");
    } finally {
      window.clearInterval(heartbeat);
      if (claimed) {
        await updateOnlineCheckout(scope, owner, "release").catch(() => {
          setError("Satış kaydı kilidi bırakılamadı. Yeniden denemeden önce bekleyin.");
        });
      }
      checkoutInFlight.current = false;
      setBusy(false);
      searchRef.current?.focus();
    }
  }

  // Ödeme formu.
  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (busy) return;
    if (unconfirmedSale) {
      await submitOnlineSale(unconfirmedSale);
      return;
    }

    setError("");
    setSuccess("");

    if (cart.length === 0) {
      setError("Önce sepete ürün ekleyin.");
      return;
    }
    const paymentError = getPaymentValidationError();
    if (paymentError) {
      setError(paymentError);
      return;
    }

    if (
      paymentMethod === "CARD" ||
      (paymentMethod === "MIXED" &&
        mixedCardCents !== null &&
        mixedCardCents > 0)
    ) {
      setShowPos(true);
      return;
    }

    await finalizeSale();
  }

  function choosePaymentMethod(method: "CASH" | "CARD" | "CREDIT" | "MIXED") {
    setPaymentMethod(method);
    setError("");
    if (method === "MIXED") {
      setMixedSplitMode("CASH");
      setCashSplitInput(payableTotal.toFixed(2));
      setCardSplitInput("0");
      setCreditSplitInput("0");
    } else if (method !== "CREDIT") {
      setSelectedCustomer(null);
      setCustomerQuery("");
      setCustomerResults([]);
    }
  }

  function editMixedSplit(method: MixedSplitMode, value: string) {
    const maximum = method === "CASH" ? payableTotal.toFixed(2)
      : new Decimal(payableTotal.toFixed(2)).sub(mixedAllocation.cash).toFixed(2);
    const normalized = normalizeMixedInput(value, maximum);
    if (normalized === null) return;
    setMixedSplitMode(method);
    if (method === "CASH") {
      setCashSplitInput(normalized);
      setCardSplitInput("0");
      setCreditSplitInput("0");
    } else if (method === "CARD") setCardSplitInput(normalized);
    else setCreditSplitInput(normalized);
  }

  return (
    <>
      {/* SANAL POS EKRANI */}

      {showPos && !unconfirmedSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-white shadow-2xl">

            <div className="bg-gray-900 px-6 py-5 text-white">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex size-11 items-center justify-center rounded-xl bg-emerald-600">
                    <CreditCard size={24} />
                  </div>

                  <div>
                    <h2 className="text-lg font-bold">
                      Sanal POS
                    </h2>

                    <p className="text-xs text-gray-400">
                      Kartlı ödeme simülasyonu
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowPos(false)}
                  disabled={busy}
                  className="rounded-lg p-2 text-gray-300 hover:bg-gray-800 disabled:opacity-50"
                >
                  <X size={22} />
                </button>
              </div>
            </div>

            <div className="p-6">
              <div className="rounded-2xl bg-gray-100 p-6 text-center">
                <p className="text-sm text-gray-500">
                  Ödenecek tutar
                </p>

                <p className="mt-3 text-4xl font-bold text-gray-900">
                  {currency(
                    paymentMethod === "MIXED"
                      ? (mixedCardCents ?? 0) / 100
                      : payableTotal,
                  )}
                </p>

                <div className="mt-5 flex items-center justify-center gap-2 text-emerald-700">
                  <CreditCard size={20} />

                  <span className="text-sm font-semibold">
                    {paymentMethod === "MIXED"
                      ? "Kart ödeme payı"
                      : "Kart ile ödeme"}
                  </span>
                </div>
              </div>

              <div className="my-6 rounded-xl border border-blue-200 bg-blue-50 p-4">
                <div className="flex items-start gap-3">
                  <AlertCircle
                    className="shrink-0 text-blue-600"
                    size={21}
                  />

                  <div>
                    <p className="font-semibold text-blue-900">
                      Harici banka POS cihazı
                    </p>

                    <p className="mt-1 text-sm text-blue-800">
                      {cardTerminal ? `${cardTerminal.label} · ${cardTerminal.provider} · ${cardTerminal.model}` : "Cihaz tanımlanmamış; harici POS cihazınızı kullanın."}
                      <br />Bu uygulama karttan para çekmez. Cihazdan yukarıdaki tutarı başarılı şekilde tahsil ettikten sonra kaydedin. Sonuç belirsizse tekrar tahsilat yapmadan cihazdan kontrol edin.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <button
                  type="button"
                  disabled={busy || cart.length === 0}
                  onClick={() => void finalizeSale()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-4 font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <CheckCircle2 size={20} />

                  {busy
                    ? "İşlem yapılıyor..."
                    : "Harici ödemeyi aldım, satışı kaydet"}
                </button>

                <button
                  type="button"
                  onClick={() => setShowPos(false)}
                  disabled={busy}
                  className="w-full rounded-xl border border-gray-200 px-5 py-3 font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                >
                  İptal et
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ANA POS EKRANI */}
      {quantityProduct && <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-3">
        <form role="dialog" aria-modal="true" aria-label="Hızlı ürün miktarı" className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 dark:bg-gray-900 dark:text-white"
          onSubmit={(event) => { event.preventDefault(); const amount = Number(quickQuantity.replace(",", "."));
            if (!Number.isFinite(amount) || amount <= 0 || amount > quantityProduct.stock || new Decimal(amount).decimalPlaces() > 3) { setError("Miktarı ve kullanılabilir stoğu kontrol edin."); return; }
            if (addProduct(quantityProduct, amount)) setQuantityProduct(null);
          }}>
          <h3 className="font-bold">{quantityProduct.name} · {quantityProduct.unit}</h3>
          <p className="text-xs">Kullanılabilir stok: {quantityProduct.stock}</p>
          <label className="block">Miktar<input ref={quantityInputRef} aria-label="Hızlı miktar" inputMode="decimal" value={quickQuantity} onChange={(event) => setQuickQuantity(event.target.value)} className="mt-1 w-full rounded border bg-transparent p-3" /></label>
          <div className="flex gap-2">{(quantityProduct.unit === "GRAM" ? [100, 250, 500] : [0.25, 0.5, 1]).map((value) => <button key={value} type="button" className="rounded border p-2" onClick={() => setQuickQuantity(String(value))}>{value}</button>)}</div>
          <div className="flex justify-between"><button type="button" onClick={() => setQuantityProduct(null)}>Vazgeç</button><button type="submit" className="rounded bg-emerald-700 px-4 py-2 text-white">Sepete ekle</button></div>
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        </form>
      </div>}

      <section aria-label="Barkod ve satış araçları" className="mb-3 rounded-xl border border-border bg-card p-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <div
                className={`relative rounded-xl border-2 bg-background transition-colors ${
                  scannerFocused
                    ? "border-primary"
                    : "border-border"
                }`}
              >
                <ScanLine
                  size={22}
                  className="absolute left-4 top-1/2 -translate-y-1/2 text-emerald-700"
                />

                <input
                  aria-label="Ürün adı veya barkod" aria-keyshortcuts="F2" ref={searchRef}
                  type="text"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={query}
                  disabled={busy}
                  onFocus={() => setScannerFocused(true)}
                  onBlur={() => setScannerFocused(false)}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setError("");
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Ürün adı yaz veya barkod okut..."
                  className="w-full rounded-2xl bg-transparent py-3 pl-12 pr-12 text-base outline-none placeholder:text-gray-400"
                />

                {query && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    disabled={busy}
                    aria-label="Aramayı temizle"
                    className="absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-700"
                  >
                    <X size={19} />
                  </button>
                )}
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs text-gray-500">
                  <Barcode size={15} />

                  Barkod okutun veya ürün adı girin.
                  <kbd className="hidden rounded border px-1.5 py-0.5 lg:inline">F2</kbd>
                </p>

                <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <span className={`size-2 rounded-full ${scannerFocused ? "bg-emerald-500" : "bg-muted-foreground"}`} />

                  {scannerFocused
                    ? "Okumaya hazır"
                    : "Arama alanına tıkla"}
                </span>
              </div>
            </div>
          <button type="button" aria-expanded={catalogOpen} aria-controls="pos-product-panel"
            disabled={busy && !catalogOpen}
            onClick={() => {
              if (catalogOpen) {
                resetBarcodeBuffer();
                setQuery("");
                setCategory("Tümü");
                setBarcodelessOnly(false);
                setCatalogOpen(false);
                searchRef.current?.focus();
              } else {
                setCatalogOpen(true);
              }
            }}
            className="flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl border border-primary px-4 text-sm font-semibold text-primary hover:bg-muted disabled:opacity-50">
            <LayoutGrid size={18} aria-hidden="true" />
            {catalogOpen ? "Ürünleri gizle" : "Ürünlerim"}
          </button>
        </div>
        {scannerFocused && error && !quantityProduct && (
          <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              {canCollect && <PosCollection storeId={storeId} userId={userId} offline={isOffline} disabled={busy || !!unconfirmedSale}
                onOpen={setToolsModalOpen} onCollected={() => { setBalanceVersion((value) => value + 1); router.refresh(); void offlineCatalog.refreshCatalog(); }} />}
          <details className="text-muted-foreground">
            <summary className="cursor-pointer py-1 font-medium">Kasa araçları</summary>
              <label className="flex min-h-9 items-center gap-1"><input type="checkbox" checked={soundEnabled} onChange={(event) => setSoundEnabled(event.target.checked)} />Okutma sesi</label>
          </details>
        </div>
        <div className="mt-2">
            {/* OFFLINE SENKRONIZASYON DURUMU */}

            <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1 ${
              isOffline
                ? "border-amber-200 bg-amber-50"
                : offlineSync.isSyncing
                  ? "border-blue-200 bg-blue-50"
                  : "border-border bg-background"
            }`}>
              <div className="flex items-center gap-2">
                <span className={`size-2.5 rounded-full ${
                  isOffline
                    ? "bg-amber-500"
                    : offlineSync.isSyncing
                      ? "bg-blue-500 animate-pulse"
                      : "bg-emerald-500"
                }`} />

                <div role="status" aria-atomic="true">
                  <p className="text-xs font-semibold text-foreground">
                    {isOffline
                      ? "Çevrimdışı · Yerel kayıt"
                      : offlineSync.isSyncing
                        ? "Satışlar senkronize ediliyor"
                        : "Çevrimiçi"}
                  </p>

                  {(isOffline || offlineSync.unsyncedCount > 0 || offlineSync.counts.failed > 0 || offlineSync.counts.conflicts > 0) && (
                    <p className="text-xs text-muted-foreground">
                      {offlineSync.unsyncedCount} bekleyen işlem
                      {offlineSync.counts.failed > 0 ? ` · ${offlineSync.counts.failed} yeniden denenecek` : ""}
                      {offlineSync.counts.conflicts > 0 ? ` · ${offlineSync.counts.conflicts} inceleme gerekli` : ""}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void offlineSync.synchronize()}
                disabled={isOffline || offlineSync.isSyncing}
                className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {offlineSync.isSyncing
                  ? "Senkronize ediliyor..."
                  : "Şimdi senkronize et"}
              </button>
            </div>

            <details className="mt-1 text-xs text-muted-foreground">
              <summary className="cursor-pointer py-1 font-medium">Bağlantı ve yerel kayıt ayrıntıları</summary>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
              <span>{offlineSync.counts.synced} aktarıldı · Son başarılı aktarım: {offlineSync.lastSyncAt ? new Date(offlineSync.lastSyncAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" }) : "Henüz yok"}</span>
              {storageState === "persisted" ? <span>Kalıcı depolama izni var</span>
                : storageState === "unsupported" ? <span>Kalıcı depolama izni desteklenmiyor</span>
                  : <button type="button" className="rounded border px-2 py-1" onClick={() => {
                    void navigator.storage.persist().then((allowed) => setStorageState(allowed ? "persisted" : "denied")).catch(() => setStorageState("unsupported"));
                  }}>Yerel depolamayı koru{storageState === "denied" ? " (izin verilmedi)" : ""}</button>}
            </div>

            </details>

            {offlineSync.review.length > 0 && (
              <details className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                <summary className="cursor-pointer font-semibold">Yönetici incelemesi gereken satışlar</summary>
                <ul className="mt-2 space-y-2 break-all">
                  {offlineSync.review.map((operation) => (
                    <li key={operation.id}>
                      {new Date(operation.createdAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })} · {operation.id}
                      {" · "}{operation.errorCode ?? "Nedeni belirlenemedi"}
                      {" · "}{operation.errorMessage}
                      {canManageFavorites && <button type="button" disabled={isOffline || offlineSync.isSyncing}
                        className="ml-2 rounded border border-amber-400 px-2 py-1 text-xs disabled:opacity-40"
                        onClick={() => {
                          const scope = offlineCatalog.scope;
                          if (!scope || !window.confirm("Aynı satış, aynı tutar ve aynı işlem kimliğiyle tekrar doğrulansın mı? Sunucu kontrolleri atlanmayacak.")) return;
                          void retryOfflineSale(scope, operation.id, operation.attempts)
                            .then(() => offlineSync.synchronize()).catch(() => setError("İşlem yeniden denenemedi; kayıt korundu."));
                        }}>Tekrar doğrula</button>}
                    </li>
                  ))}
                </ul>
              </details>
            )}

        </div>
      </section>

      <div className="@container">
      <div data-pos-layout style={{ "--pos-cart-fr": `${cartWidth}fr`, "--pos-products-fr": `${100 - cartWidth}fr` } as CSSProperties}
        className={`grid items-start gap-3 tabular-nums ${catalogOpen
        ? "@min-[760px]:grid-cols-[minmax(20rem,var(--pos-cart-fr))_1rem_minmax(16rem,var(--pos-products-fr))] @min-[1240px]:grid-cols-[minmax(20rem,var(--pos-cart-fr))_1rem_minmax(16rem,var(--pos-products-fr))_minmax(19rem,27%)]"
        : "@min-[760px]:grid-cols-[minmax(0,1fr)_minmax(20rem,36%)]"}`}>
        {/* Catalog is optional. Favorites remain mounted to maintain their local cache. */}
        <section id="pos-product-panel" ref={productPanelRef} aria-labelledby="pos-catalog-title" hidden={!catalogOpen}
          className="min-w-0 overflow-hidden rounded-xl border border-border bg-card @min-[760px]:col-start-3 @min-[760px]:row-start-1 @min-[760px]:row-span-2 @min-[1240px]:row-span-1">
          <div className="border-b border-border bg-muted/40 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 id="pos-catalog-title" className="text-base font-semibold">Ürünlerim</h3>
              <a href="#pos-cart" className="text-sm font-medium text-primary underline @min-[760px]:hidden">Sepete git · {cart.length}</a>
            </div>
            <PosFavoritesPanel storeId={storeId} products={products} initialIds={favoriteIds} available={favoritesAvailable}
              onSaved={onFavoritesSaved}
              canManage={canManageFavorites} offline={isOffline} onSelect={(item) => { const product = products.find((p) => p.id === item.id); if (product) chooseProduct(product); }} />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <label className="flex min-h-9 items-center gap-1"><input type="checkbox" checked={barcodelessOnly} onChange={(event) => setBarcodelessOnly(event.target.checked)} />Barkodsuz ürünler</label>
            </div>
          </div>

          {catalogOpen && <>
          {/* KATEGORİLER */}

          <div className="border-b border-gray-100 px-3 py-2 sm:px-4">
            <div className="mb-3 flex items-center gap-2">
              <LayoutGrid
                size={17}
                className="text-emerald-700"
              />

              <h4 className="text-sm font-semibold text-gray-800">
                Kategoriler
              </h4>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-2">
              {categories.map((item) => {
                const count =
                  item === "Tümü"
                    ? products.length
                    : categoryCounts.get(item) ?? 0;

                return (
                  <button
                    key={item} aria-pressed={category === item}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setCategory(item);
                      setError("");
                    }}
                    className={`shrink-0 rounded-xl border px-4 py-2.5 text-sm font-medium transition ${
                      category === item
                        ? "border-emerald-700 bg-emerald-700 text-white shadow-sm"
                        : "border-gray-200 bg-white text-gray-700 hover:border-emerald-300 hover:bg-emerald-50"
                    }`}
                  >
                    {item}

                    <span
                      className={`ml-2 text-xs ${
                        category === item
                          ? "text-emerald-100"
                          : "text-gray-400"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>



          {/* ÜRÜN LİSTESİ */}

          <div className="p-3 sm:p-4">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h4 className="font-semibold text-gray-900">
                  {category === "Tümü"
                    ? "Bütün ürünler"
                    : category}
                </h4>

                <p className="mt-1 text-xs text-gray-500">
                  {lastProductPage > 0
                    ? `${filteredProducts.length} ürün · ${productStart + 1}–${productEnd} gösteriliyor`
                    : `${filteredProducts.length} ürün listeleniyor`}
                </p>
              </div>

              <Package
                size={21}
                className="text-gray-400"
              />
            </div>

            {filteredProducts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-gray-300 py-14 text-center">
                <Package
                  size={36}
                  className="mx-auto text-gray-300"
                />

                <p className="mt-3 font-medium text-gray-700">
                  Ürün bulunamadı
                </p>

                <p className="mt-1 text-sm text-gray-500">
                  Arama kelimesini veya kategoriyi değiştirebilirsin.
                </p>

                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setCategory("Tümü");
                    setError("");
                    searchRef.current?.focus();
                  }}
                  className="mt-4 text-sm font-semibold text-emerald-700 hover:underline"
                >
                  Filtreleri temizle
                </button>
              </div>
            ) : (
              <div role="region" aria-label="Ürün listesi" tabIndex={0} className="grid max-h-[55dvh] grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-2 overflow-y-auto p-1 lg:max-h-[65dvh]">
                {filteredProducts.slice(productStart, productEnd).map((product) => {
                  const inCart = cart.find(
                    (item) => item.productId === product.id,
                  );

                  const outOfStock = product.stock <= 0;

                  return (
                    <button
                      key={product.id}
                      type="button"
                      disabled={busy || outOfStock}
                      onClick={() => chooseProduct(product)}
                      className="group relative min-w-0 rounded-xl border border-gray-200 p-3 text-left transition hover:border-emerald-400 hover:bg-emerald-50/50 hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="line-clamp-2 min-h-10 break-words text-sm font-semibold text-gray-900">
                            {product.name}
                          </p>

                          <p className="mt-1 text-xs break-words text-gray-500">
                            {product.category}
                          </p>
                        </div>

                        <span className="flex min-h-8 min-w-8 px-1 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 transition group-hover:bg-emerald-100">
                          {inCart ? (
                            <span className="text-sm font-bold">
                              {formatQuantity(inCart.quantity)}
                            </span>
                          ) : (
                            <Plus size={19} />
                          )}
                        </span>
                      </div>

                      <p className="mt-2 text-lg font-bold text-emerald-800">
                        {currency(product.price)}

                        <span className="ml-1 text-xs font-normal text-gray-500">
                          / {unitLabels[product.unit]}
                        </span>
                      </p>

                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`text-xs font-medium ${
                            outOfStock
                              ? "text-red-600"
                              : product.stock <= 5
                                ? "text-orange-700 dark:text-orange-300"
                                : "text-gray-500"
                          }`}
                        >
                          Stok: {formatQuantity(product.stock)}{" "}
                          {unitLabels[product.unit]}
                        </span>

                        <span className="text-xs text-blue-700">
                          KDV %{product.vatRate}
                        </span>
                      </div>

                      {product.barcode && (
                        <div className="mt-2 flex items-center gap-1.5 break-all border-t border-gray-100 pt-1 text-xs text-gray-500">
                          <Barcode size={14} />

                          {product.barcode}
                        </div>
                      )}

                      {outOfStock && (
                        <span className="mt-2 block text-xs font-semibold text-red-600">
                          Stokta yok
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {lastProductPage > 0 && (
              <nav aria-label="POS ürün sayfaları" className="mt-2 flex items-center justify-between gap-2 text-sm">
                <button type="button" className="min-h-10 rounded-lg border px-3 disabled:opacity-50"
                  disabled={productPageIndex === 0}
                  onClick={() => setProductPage({ filterKey, index: productPageIndex - 1 })}>Önceki ürünler</button>
                <span aria-live="polite">{productPageIndex + 1} / {lastProductPage + 1}</span>
                <button type="button" className="min-h-10 rounded-lg border px-3 disabled:opacity-50"
                  disabled={productPageIndex === lastProductPage}
                  onClick={() => setProductPage({ filterKey, index: productPageIndex + 1 })}>Sonraki ürünler</button>
              </nav>
            )}
          </div>
          {/* BAĞIMSIZ BARKOD SORGULAMA */}
          <details className="border-t border-border p-3">
            <summary className="cursor-pointer text-sm font-medium text-muted-foreground">Harici ürün ve fiyat sorgulama</summary>
          <div className="mx-5 my-5 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 sm:mx-6">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                <Barcode size={21} />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="font-semibold text-gray-900">
                  BarkodOku ürün sorgulama
                </h4>
                <p className="mt-1 text-xs text-gray-500">
                  Barkod numarasıyla ürün adı ve mevcut fiyat kayıtlarını sorgula.
                </p>
              </div>
            </div>

            <form
              className="mt-4 flex flex-col gap-2 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault();
                void searchBarkodOku();
              }}
            >
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={14}
                aria-label="BarkodOku sorgu barkodu" value={barkodOkuBarcode}
                onChange={(event) => {
                  setBarkodOkuBarcode(event.target.value.replace(/\D/g, "").slice(0, 14));
                  setBarkodOkuError("");
                }}
                placeholder="8–14 haneli barkod numarası"
                disabled={barkodOkuLoading || busy}
                className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-600"
              />
              <button
                type="submit"
                disabled={barkodOkuLoading || busy}
                className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {barkodOkuLoading ? "Sorgulanıyor..." : "Barkodu sorgula"}
              </button>
            </form>

            {barkodOkuError && (
              <p role="status" className="mt-3 text-sm text-red-600">
                {barkodOkuError}
              </p>
            )}

            {barkodOkuItems.map((item, index) => (
              <div
                key={`${item.barcode}-${index}`}
                className="mt-3 rounded-xl border border-emerald-200 bg-white p-3"
              >
                <p className="font-semibold text-gray-900">
                  {item.text || "Ürün adı bulunamadı"}
                </p>
                <p className="mt-2 text-sm text-gray-600">
                  Barkod: {item.barcode}
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  {item.priceCount
                    ? `${item.priceCount} fiyat kaydı bulundu.`
                    : "Henüz fiyat bilgisi bulunmuyor."}
                </p>
              </div>
            ))}
          </div>

          {/* MANUEL NEKAÇA FİYAT SORGUSU */}
          {query.trim().length >= 2 && (
            <div className="mx-5 mb-5 rounded-2xl border border-blue-100 bg-blue-50/50 p-4 sm:mx-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="font-semibold text-gray-900">
                    Nekaça fiyat karşılaştırması
                  </h4>
                  <p className="mt-1 text-xs text-gray-500">
                    Yalnızca butona bastığında sorgulama yapılır.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void searchNekaca()}
                  disabled={nekacaLoading || nekacaQueriedQuery === query.trim()}
                  className="rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {nekacaLoading
                    ? "Sorgulanıyor..."
                    : nekacaQueriedQuery === query.trim()
                      ? "Sorgulandı"
                      : "Nekaça'da fiyat sorgula"}
                </button>

              </div>

              {nekacaError && (
                <p className="mt-3 text-sm text-gray-600">
                  {nekacaError}
                </p>
              )}

              {nekacaItems.map((item) => (
                <div
                  key={item.id}
                  className="mt-3 rounded-xl border border-blue-100 bg-white p-3"
                >
                  <p className="font-semibold text-sm text-gray-900">
                    {item.name}
                  </p>

                  <p className="mt-2 text-xl font-bold text-blue-800">
                    {item.price.min.toLocaleString("tr-TR", {
                      style: "currency",
                      currency: item.price.currency || "TRY",
                    })}
                  </p>

                  <p className="mt-1 text-xs text-gray-500">
                    {item.price.offer_count} teklif
                  </p>

                  <p className="mt-1 text-xs text-gray-400">
                    Son güncelleme:{" "}
                    {new Date(item.price.checked_at).toLocaleString("tr-TR")}
                  </p>

                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-block text-sm font-semibold text-blue-700 hover:underline"
                  >
                    Nekaça&apos;da incele →
                  </a>
                </div>
              ))}

              {nekacaItems.length > 0 && (
                <div className="mt-3 border-t border-blue-100 pt-3">
                  <p className="text-xs text-gray-500">
                    Fiyatlar mağazalar tarafından değiştirilebilir.
                  </p>
                  <p className="mt-1 text-xs text-gray-600">
                    Fiyatlar:{" "}
                    <a
                      href="https://www.nekaca.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 underline"
                    >
                      Nekaça
                    </a>
                  </p>
                </div>
              )}
            </div>
          )}
          </details>
          </>}
        </section>

        {catalogOpen && (
          <div role="separator" aria-label="Sepet genişliği" aria-orientation="vertical" aria-controls="pos-cart pos-product-panel"
            aria-valuemin={MIN_POS_CART_WIDTH} aria-valuemax={MAX_POS_CART_WIDTH} aria-valuenow={cartWidth}
            aria-valuetext={`Sepet genişliği yüzde ${cartWidth}`}
            tabIndex={0} title="Sepeti büyütmek için sağa sürükleyin. Çift tıklama: varsayılan genişlik."
            onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={finishResize}
            onPointerCancel={finishResize} onLostPointerCapture={finishResize} onKeyDown={resizeWithKeyboard}
            onDoubleClick={() => resizeCart(DEFAULT_POS_CART_WIDTH, true)}
            className="group hidden min-h-28 self-stretch cursor-col-resize touch-none select-none items-center justify-center rounded-lg bg-muted/60 text-muted-foreground hover:bg-primary/15 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary @min-[760px]:col-start-2 @min-[760px]:row-start-1 @min-[760px]:row-span-2 @min-[760px]:flex @min-[1240px]:row-span-1">
            <GripVertical size={18} aria-hidden="true" className="sticky top-1/2 shrink-0" />
          </div>
        )}

        {/* SEPET ALANI */}

        <section id="pos-cart" ref={receiptPanelRef} aria-label="Satış sepeti" tabIndex={-1} className="min-w-0 scroll-mt-24 rounded-xl border border-border bg-card p-3 sm:p-4 @min-[760px]:col-start-1 @min-[760px]:row-start-1">

          <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
            <div>
              <h3 className="text-lg font-semibold tracking-tight">
                Satış sepeti
              </h3>

              <button type="button" disabled={busy} onClick={() => searchRef.current?.focus()}
                className="min-h-11 text-sm font-medium text-emerald-700 @min-[760px]:hidden dark:text-emerald-300">
                ← Ürün aramaya dön
              </button>
            </div>

            <span className="flex items-center gap-1.5 rounded-md bg-muted px-2.5 py-1.5 text-sm font-medium">
              <ShoppingCart size={16} aria-hidden="true" />
              {cart.length} ürün
            </span>
          </div>

          {/* SEPET ÜRÜNLERİ */}

          {cart.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Sepette ürün ara"
                value={cartSearch}
                onChange={(event) => setCartSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.stopPropagation();
                    setCartSearch("");
                  }
                }}
                placeholder="Sepette ara"
                className="min-h-11 min-w-32 flex-1 rounded-lg border border-gray-200 bg-transparent px-3 text-sm focus:border-emerald-600 dark:border-gray-700"
              />
              {cartFilter && (
                <span role="status" className="text-xs text-gray-600 dark:text-gray-300">
                  {visibleCart.length} / {cartDetails.length} ürün · Ödeme tüm sepeti kapsar
                </span>
              )}
            </div>
          )}

          {cartDetails.length === 0 ? (
            <div className="flex min-h-[clamp(12rem,34dvh,23rem)] flex-col items-center justify-center py-6 text-center">
              <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-gray-50">
                <ShoppingCart
                  size={30}
                  className="text-gray-300"
                />
              </div>

              <p className="mt-4 font-medium text-gray-700">
                Sepet henüz boş
              </p>

              <p className="mt-1 text-sm text-gray-400">
                Barkod okutun veya Ürünlerim üzerinden ürün seçin.
              </p>
            </div>
          ) : (
            <div role="region" aria-label="Sepetteki ürünler" tabIndex={0} className="mt-2 max-h-[clamp(12rem,48dvh,42rem)] divide-y divide-border overflow-y-auto overscroll-contain rounded-lg px-1 tabular-nums">
              {!visibleCart.length && (
                <div className="py-3 text-center text-sm">
                  Sepette eşleşen ürün yok.
                  <button type="button" onClick={() => setCartSearch("")} className="min-h-11 px-2 font-semibold underline">
                    Tümünü göster
                  </button>
                </div>
              )}
              {visibleCart.map((item) => {
                const gross = item.price * item.quantity;

                const vat = calculateVatIncluded(
                  gross,
                  item.vatRate,
                );

                return (
                  <div key={item.id} ref={highlightedProduct === item.id ? highlightedRowRef : null}
                    className={`p-2 ${highlightedProduct === item.id ? "rounded-lg bg-emerald-50 dark:bg-emerald-950" : ""}`}>

                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-gray-900">
                          {item.name}
                        </p>

                        <p className="mt-1 text-xs text-gray-500">
                          {currency(item.price)} /{" "}
                          {unitLabels[item.unit]} · KDV %{item.vatRate} dahil ({currency(vat)})
                        </p>
                      </div>

                      <p className="shrink-0 font-bold text-gray-900">
                        {currency(gross)}
                      </p>
                    </div>

                    {/* MİKTAR KONTROLÜ */}

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            changeQuantity(
                              item.id,
                              -getQuantityStep(item.unit),
                            )
                          }
                          aria-label="Miktarı azalt"
                          className="flex size-11 touch-manipulation items-center justify-center rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-50"
                        >
                          <Minus size={16} />
                        </button>

                        <input
                          type="text"
                          inputMode="decimal"
                          value={
                            quantityInputs[item.id] ??
                            String(item.quantity)
                          }
                          disabled={busy}
                          onChange={(event) =>
                            updateQuantity(
                              item.id,
                              event.target.value,
                            )
                          }
                          onBlur={() =>
                            finalizeQuantityInput(item.id)
                          }
                          aria-label={`${item.name} miktarı`}
                          className="min-h-11 w-20 rounded-lg border border-gray-200 px-2 py-2 text-center text-sm font-semibold outline-none focus:border-emerald-600"
                        />

                        <button
                          type="button"
                          disabled={
                            busy ||
                            item.quantity +
                              getQuantityStep(item.unit) >
                              item.stock
                          }
                          onClick={() =>
                            changeQuantity(
                              item.id,
                              getQuantityStep(item.unit),
                            )
                          }
                          aria-label="Miktarı artır"
                          className="flex size-11 touch-manipulation items-center justify-center rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-50"
                        >
                          <Plus size={16} />
                        </button>

                        <span className="text-xs text-gray-500">
                          {unitLabels[item.unit]}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => removeProduct(item.id)}
                        aria-label={`${item.name} ürününü sil`}
                        className="grid size-11 place-items-center rounded-lg text-red-600 transition hover:bg-red-50 dark:text-red-400"
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>


                  </div>
                );
              })}
            </div>
          )}

          {/* SEPETİ TEMİZLE */}
          {cart.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span>{totalQuantity} toplam miktar · {cart.length} farklı ürün</span>
            <button type="button" disabled={busy || !!unconfirmedSale || !lastAddition} onClick={() => {
              if (!lastAddition) return;
              if (lastAddition.productId && lastAddition.addedQuantity) {
                const id = lastAddition.productId; const amount = lastAddition.addedQuantity;
                setCart((items) => items.flatMap((item) => item.productId !== id ? [item]
                  : new Decimal(item.quantity).lte(amount) ? [] : [{ ...item, quantity: new Decimal(item.quantity).sub(amount).toNumber() }]));
                setQuantityInputs((values) => { const next = { ...values }; delete next[id]; return next; });
              } else { setCart(lastAddition.items); setPriceSnapshots(lastAddition.prices); setQuantityInputs(lastAddition.quantityInputs); }
              setLastAddition(null);
            }} className="ml-auto min-h-11 rounded-lg border px-3 font-medium disabled:opacity-40">Son eklemeyi geri al</button>
          </div>}

          {cart.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={clearCart}
              className="mt-1 flex min-h-11 items-center gap-1.5 text-xs font-semibold text-red-600 hover:underline disabled:opacity-50"
            >
              <Trash2 size={14} />
              Sepeti temizle
            </button>
          )}

          {/* ÖDEME FORMU */}

          {cartDetails.some((item) => {
            const product = products.find((product) => product.id === item.id);
            return product && (product.price !== item.price || product.vatRate !== item.vatRate);
          }) && <button type="button" disabled={busy} className="my-2 rounded border border-amber-400 px-3 py-2 text-sm text-amber-800 dark:text-amber-200"
            onClick={() => setPriceSnapshots((current) => ({ ...current,
              ...Object.fromEntries(cart.flatMap((item) => {
                const product = products.find((product) => product.id === item.productId);
                return product ? [[product.id, { price: product.price, vatRate: product.vatRate, name: product.name }]] : [];
              })),
            }))}>Güncel fiyatları uygula</button>}

        </section>

        <section aria-label="Ödeme" className={`min-w-0 rounded-xl border border-border bg-card p-3 sm:p-4 ${catalogOpen ? "@min-[760px]:col-start-1 @min-[760px]:row-start-2 @min-[1240px]:col-start-4 @min-[1240px]:row-start-1" : "@min-[760px]:col-start-2 @min-[760px]:row-start-1"}`}>
          <form
            ref={checkoutFormRef}
            onSubmit={handleSubmit}
            aria-labelledby="pos-checkout-title"
            className="space-y-3"
          >

              <div className="rounded-xl bg-[#10382e] p-4 text-[#effbf4]">
                <div className="flex flex-wrap items-center justify-between gap-3">

                  <div>
                    <p className="text-sm font-medium">
                      Genel toplam
                    </p>

                    <p className="mt-1 text-xs text-[#c2e0d0]">
                      KDV dahil
                    </p>
                  </div>

                  <p className="min-w-0 break-words text-[clamp(1.75rem,4vw,2.4rem)] font-semibold leading-none tracking-tight tabular-nums">
                    {currency(payableTotal)}
                  </p>

                </div>
              </div>

            {/* ÖDEME YÖNTEMİ */}

            <div>
              <h3 id="pos-checkout-title" className="mb-3 text-sm font-semibold text-foreground">
                Ödeme yöntemi
              </h3>

              {isOffline && <p className="mb-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-950">Kart ve çoklu ödeme için bağlantı gerekir. Nakit ve veresiye satışlar bu cihazda saklanır ve bağlantı kurulunca sunucuya aktarılır.</p>}
              <div role="group" aria-label="Ödeme yöntemi" className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">

                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={paymentMethod === "CASH"}
                  onClick={() => choosePaymentMethod("CASH")}
                  className={`flex items-center justify-center min-h-11 gap-1 rounded-lg border px-2 py-2 disabled:opacity-50 text-sm font-semibold transition ${
                    paymentMethod === "CASH"
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <Banknote size={19} />
                  Nakit
                </button>

                <button
                  type="button"
                  disabled={busy || isOffline}
                  aria-pressed={paymentMethod === "CARD"}
                  onClick={() => choosePaymentMethod("CARD")}
                  className={`flex items-center justify-center min-h-11 gap-1 rounded-lg border px-2 py-2 disabled:opacity-50 text-sm font-semibold transition ${
                    paymentMethod === "CARD"
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <CreditCard size={19} />
                  Kart
                </button>

                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={paymentMethod === "CREDIT"}
                  onClick={() => choosePaymentMethod("CREDIT")}
                  className={`flex items-center justify-center min-h-11 gap-1 rounded-lg border px-2 py-2 disabled:opacity-50 text-xs font-semibold transition sm:text-sm ${
                    paymentMethod === "CREDIT"
                      ? "border-amber-600 bg-amber-50 text-amber-800"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <UserRound size={18} />
                  Veresiye
                </button>

                <button
                  type="button"
                  disabled={busy || isOffline}
                  aria-pressed={paymentMethod === "MIXED"}
                  onClick={() => choosePaymentMethod("MIXED")}
                  className={`flex items-center justify-center min-h-11 gap-1 rounded-lg border px-2 py-2 disabled:opacity-50 text-xs font-semibold transition sm:text-sm ${
                    paymentMethod === "MIXED"
                      ? "border-blue-600 bg-blue-50 text-blue-800"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  Çoklu ödeme
                </button>
              </div>
            </div>

            {paymentMethod === "MIXED" && (
              <div className="space-y-3 rounded-xl border border-border bg-muted p-3">
                <p className="text-sm font-semibold text-foreground">
                  Ödeme dağılımı
                </p>
                {([
                  ["Nakit", mixedAllocation.display.cash, "CASH"],
                  ["Kart", mixedAllocation.display.card, "CARD"],
                  ["Veresiye", mixedAllocation.display.credit, "CREDIT"],
                ] as const).map(([label, value, method]) => (
                  <label key={label} className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium text-gray-700">{label}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={value}
                      onChange={(event) => editMixedSplit(method, event.target.value)}
                      disabled={busy}
                      aria-label={`${label} ödeme tutarı`}
                      className="min-h-11 w-32 min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-right tabular-nums"
                    />
                  </label>
                ))}
                <p className="text-xs text-gray-600" aria-live="polite">
                  Dağıtılan:{" "}
                  {mixedTotalCents === null
                    ? "Geçersiz tutar"
                    : currency(mixedTotalCents / 100)}{" "}
                  / {currency(payableTotal)}
                </p>
              </div>
            )}

            {needsCreditCustomer && (
              <div className="space-y-2">
                <label htmlFor="credit-customer" className="text-sm font-semibold text-gray-800">
                  Veresiye müşterisi
                </label>
                {selectedCustomer && <PosCustomerDebt key={selectedCustomer.id} id={selectedCustomer.id}
                  credit={paymentMethod === "CREDIT" ? payableTotal.toFixed(2) : mixedAllocation.credit}
                  offline={isOffline} customers={offlineCatalog.customers} operations={offlineSync.operations}
                  refreshKey={`${offlineSync.lastSyncAt ?? ""}:${balanceVersion}`} />}
                {selectedCustomer ? (
                  <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-3">
                    <span className="text-sm font-medium text-amber-950">
                      {selectedCustomer.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomer(null);
                        setCustomerQuery("");
                        setCustomerResults([]);
                      }}
                      className="text-xs font-semibold text-amber-800 underline"
                    >
                      Değiştir
                    </button>
                  </div>
                ) : (
                  <>
                    <input
                      id="credit-customer"
                      type="search"
                      value={customerQuery}
                      onChange={(event) => {
                        setCustomerQuery(event.target.value);
                        setCustomerResults([]);
                        setCustomerResults([]);
                        setCustomerSearchError("");
                      }}
                      placeholder="Müşteri adının en az 2 harfini yazın"
                      autoComplete="off"
                      className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-emerald-600"
                    />
                    {customerSearchError && (
                      <p role="alert" className="text-xs text-red-700">
                        {customerSearchError}
                      </p>
                    )}
                    {customerResults.length > 0 && (
                      <ul className="max-h-44 overflow-y-auto rounded-xl border border-gray-200 bg-white">
                        {customerResults.map((customer) => (
                          <li key={customer.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCustomer(customer);
                                setCustomerQuery(customer.name);
                                setCustomerResults([]);
                              }}
                              className="w-full px-3 py-2.5 text-left text-sm hover:bg-emerald-50"
                            >
                              {customer.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {customerQuery.trim().length >= 2 &&
                      !customerSearchError &&
                      customerResults.length === 0 && (
                        <p className="text-xs text-gray-500">
                          Sonuç yoksa önce müşteri kaydı oluşturun.
                        </p>
                      )}
                  </>
                )}
              </div>
            )}

            {/* FİYAT HESAPLAMALARI */}

            <div className="space-y-3 border-t border-border pt-3">
              <details className="rounded-lg border border-border px-3 py-2">
                <summary className="cursor-pointer text-sm font-medium">İndirim ve vergi ayrıntıları{displayedDiscount > 0 ? ` · −${currency(displayedDiscount)}` : ""}</summary>
                <div className="mt-3 space-y-3">
              <div className="flex justify-between text-sm text-gray-500">
                <span>Toplam ürün miktarı</span>
                <span>{formatQuantity(totalQuantity)}</span>
              </div>

              <div className="flex justify-between text-sm text-gray-500">
                <span>{campaignVat ? "İndirim sonrası ara toplam (KDV hariç)" : "Ara toplam (KDV hariç)"}</span>
                <span>{currency(subtotal)}</span>
              </div>

              <div className="flex justify-between text-sm text-gray-500">
                <span>Toplam KDV</span>
                <span>{currency(totalVat)}</span>
              </div>

              <label className="flex items-center justify-between gap-3 text-sm text-gray-600">
                <span>İndirim (₺)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={discountInput}
                  onChange={(event) => setDiscountInput(event.target.value)}
                  disabled={busy}
                  className="w-32 rounded-lg border border-gray-200 px-3 py-2 text-right text-gray-900"
                />
              </label>

              <div className="flex items-center justify-between gap-2 text-sm">
                {!isOffline && <button type="button" disabled={busy || !cart.length || Boolean(unconfirmedSale)}
                  onClick={() => void fetchCampaignQuote()} className="rounded-lg border px-3 py-2">
                  Kampanya hesapla
                </button>}
                {currentCampaign && <button type="button" disabled={busy || Boolean(unconfirmedSale)}
                  onClick={() => setCampaignQuote(null)} className="underline">Kampanyayı kaldır</button>}
              </div>
              {currentCampaign && <p className="text-sm text-gray-600">
                Kampanya indirimi: {currency(currentCampaign.applied.reduce((sum, item) => sum.plus(item.discount), new Decimal(0)).toNumber())}
                {" · Son geçerlilik: "}{new Intl.DateTimeFormat("tr-TR", {
                  timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", second: "2-digit",
                }).format(currentCampaign.expiresAt)}
              </p>}
                </div>
              </details>

              {paymentMethod === "CASH" ||
              (paymentMethod === "MIXED" &&
                mixedCashCents !== null &&
                mixedCashCents > 0) ? (
                <div className="space-y-2 rounded-xl border border-gray-200 p-3">
                  <div className="flex flex-wrap gap-2">{(cart.length > 0 ? cashSuggestions(cashDue) : []).map((value, index) => <button key={value} type="button" disabled={busy}
                    onClick={() => setCashReceivedInput(value)} className="min-h-11 rounded-lg border border-emerald-200 px-3 text-sm font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950 text-emerald-800 dark:text-emerald-200">{index === 0 ? "Tam tutar: " : ""}{currency(Number(value))}</button>)}</div>
                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium text-gray-700">Alınan nakit</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={cashReceivedInput}
                      onChange={(event) => setCashReceivedInput(event.target.value)}
                      disabled={busy}
                      placeholder="0,00"
                      className="w-32 rounded-lg border border-gray-200 px-3 py-2 text-right"
                    />
                  </label>
                  <div className="flex justify-between text-sm text-gray-600">
                    <span>Para üstü</span>
                    <span className="font-semibold">
                      {currency(Number(cashStatus.change))}
                    </span>
                  </div>
                  {cashReceivedInput && (!cashStatus.valid || new Decimal(cashStatus.shortage).gt(0)) && <p role="alert" className="text-xs font-semibold text-red-600">{cashStatus.valid ? `Eksik nakit: ${currency(Number(cashStatus.shortage))}` : "Geçerli bir nakit tutarı girin."}</p>}
                </div>
              ) : null}
            </div>

            {/* HATA MESAJI */}

            {error && !scannerFocused && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
              >
                <AlertCircle
                  size={18}
                  className="mt-0.5 shrink-0"
                />

                <p>{error}</p>
              </div>
            )}

            {/* BAŞARI MESAJI */}

            {unconfirmedSale && !requestBusy && (
              <button
                type="button"
                onClick={() => void submitOnlineSale(unconfirmedSale)}
                className="w-full rounded-xl border border-amber-300 bg-amber-50 p-3 font-semibold text-amber-900"
              >
                Önceki satışın sonucunu doğrula
              </button>
            )}

            {success && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
              >
                <CheckCircle2
                  size={19}
                  className="mt-0.5 shrink-0"
                />

                <p>{success}</p>
                {receiptSaleId && (
                  <Link
                    href={`/sales/history/${receiptSaleId}`}
                    className="ml-auto shrink-0 font-semibold underline"
                  >
                    Fişi aç / yazdır
                  </Link>
                )}
              </div>
            )}

            {/* SATIŞI TAMAMLA */}

            <button
              type="submit"
              aria-keyshortcuts="F8"
              disabled={busy || checkoutCooldown || cart.length === 0}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-4 text-base font-bold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {requestBusy ? (
                <>
                  <span className="size-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />

                  Satış kaydediliyor...
                </>
              ) : (
                <>
                  <CheckCircle2 size={20} />

                  Satışı tamamla
                  <kbd aria-hidden="true" className="hidden rounded border border-white/50 px-1.5 text-xs lg:inline">F8</kbd>
                </>
              )}
            </button>


          </form>
        </section>

      </div>
      </div>
    </>
  );
}
