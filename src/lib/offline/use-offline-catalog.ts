"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { OfflineScope } from "./types";
import type { OfflineProduct, OfflineCustomer, OfflineCashSession } from "./catalog-types";
import { createOfflineScope, belongsToScope } from "./scope";
import { activateVerifiedPosSession, rememberPreparedPosSession, prepareRecoveryAssets } from "./recovery-session";
import {
  getOfflineProducts,
  getOfflineCustomers,
  getOfflineCashSession,
  syncOfflineCatalog,
} from "./catalog";

type SyncStatus =
  | "LOADING"
  | "ONLINE"
  | "OFFLINE"
  | "SYNCING"
  | "ERROR";

export function useOfflineCatalog(
  storeId: string,
  userId: string,
  prepareSession = true,
) {
  const [products, setProducts] = useState<OfflineProduct[]>([]);
  const [customers, setCustomers] = useState<OfflineCustomer[]>([]);
  const [cashSession, setCashSession] = useState<OfflineCashSession | null>(null);
  const [isCatalogLoaded, setIsCatalogLoaded] = useState(false);
  const [scope, setScope] = useState<OfflineScope | null>(null);
  const [status, setStatus] = useState<SyncStatus>("LOADING");
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const syncingRef = useRef(false);
  const mountedRef = useRef(false);
  const epochRef = useRef<string | null>(null);
  const activeScopeRef = useRef<OfflineScope | null>(null);

  const loadLocalProducts = useCallback(
    async (currentScope: OfflineScope) => {
      const cached = await getOfflineProducts(currentScope);

      if (mountedRef.current && activeScopeRef.current && belongsToScope(currentScope, activeScopeRef.current)) {
        setProducts(cached);
        setIsCatalogLoaded(true);
      }
    },
    [],
  );

  const loadLocalCustomers = useCallback(
    async (currentScope: OfflineScope) => {
      const cached = await getOfflineCustomers(currentScope);

      if (mountedRef.current && activeScopeRef.current && belongsToScope(currentScope, activeScopeRef.current)) {
        setCustomers(cached);
      }
    },
    [],
  );

  const loadLocalCashSession = useCallback(
    async (currentScope: OfflineScope) => {
      const cached = await getOfflineCashSession(currentScope);

      if (mountedRef.current && activeScopeRef.current && belongsToScope(currentScope, activeScopeRef.current)) {
        setCashSession(cached);
      }
    },
    [],
  );

  const synchronize = useCallback(
    async (currentScope: OfflineScope): Promise<boolean> => {
      if (!navigator.onLine || syncingRef.current) {
        return false;
      }

      syncingRef.current = true;

      if (mountedRef.current) {
        setStatus("SYNCING");
        setError(null);
      }

      try {
        await syncOfflineCatalog(currentScope);

        await loadLocalProducts(currentScope);
        await loadLocalCustomers(currentScope);
        await loadLocalCashSession(currentScope);

        if (mountedRef.current) {
          if (prepareSession && epochRef.current) {
            await rememberPreparedPosSession(currentScope, epochRef.current);
            void prepareRecoveryAssets();
          }
          setLastSyncAt(new Date().toISOString());
          setStatus("ONLINE");
        }

        return true;
      } catch (err) {
        if (mountedRef.current) {
          setStatus(navigator.onLine ? "ERROR" : "OFFLINE");
          setError(
            err instanceof Error
              ? err.message
              : "Katalog senkronizasyonu başarısız.",
          );
        }

        return false;
      } finally {
        syncingRef.current = false;
      }
    },
    [loadLocalProducts, loadLocalCustomers, loadLocalCashSession, prepareSession],
  );

  const refreshCatalog = useCallback(async (): Promise<boolean> => {
    if (!scope) return false;

    return synchronize(scope);
  }, [scope, synchronize]);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    let currentScope: OfflineScope | null = null;

    async function initialize() {
      try {
        await Promise.resolve();
        if (!active) return;
        currentScope = createOfflineScope(storeId, userId);
        activeScopeRef.current = currentScope;
        setProducts([]); setCustomers([]); setCashSession(null); setIsCatalogLoaded(false);
        setScope(currentScope);
        if (prepareSession) epochRef.current = await activateVerifiedPosSession(currentScope);
        await loadLocalProducts(currentScope);
        await loadLocalCustomers(currentScope);
        await loadLocalCashSession(currentScope);

        if (!mountedRef.current) return;

        if (navigator.onLine) {
          await synchronize(currentScope);
        } else {
          setStatus("OFFLINE");
        }
      } catch {
        if (mountedRef.current) {
          setStatus("ERROR");
          setError("Yerel ürün kataloğu okunamadı.");
        }
      }
    }

    function handleOnline() {
      if (!currentScope) return;
      setStatus("ONLINE");
      void synchronize(currentScope);
    }

    function handleOffline() {
      setStatus("OFFLINE");
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    void initialize();

    return () => {
      active = false;
      mountedRef.current = false;
      activeScopeRef.current = null;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [storeId, userId, loadLocalProducts, loadLocalCustomers, loadLocalCashSession, synchronize, prepareSession]);

  const matchesScope = scope?.storeId === storeId && scope?.userId === userId;
  return {
    products: matchesScope ? products : [],
    customers: matchesScope ? customers : [],
    cashSession: matchesScope ? cashSession : null,
    isCatalogLoaded: matchesScope && isCatalogLoaded,
    scope: matchesScope ? scope : null,
    status,
    isOnline: status === "ONLINE" || status === "SYNCING",
    isSyncing: status === "SYNCING",
    lastSyncAt,
    error,
    refreshCatalog,
  };
}
