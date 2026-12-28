"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { OfflineOperation, OfflineScope } from "./types";
import {
  getQueuedOperations,
} from "./queue";
import { syncPendingSales } from "./sync-engine";
import { filterScopedRecords } from "./scope";

type SyncState = {
  pending: number;
  syncing: number;
  failed: number;
  conflicts: number;
  synced: number;
};

const emptyState: SyncState = {
  pending: 0,
  syncing: 0,
  failed: 0,
  conflicts: 0,
  synced: 0,
};

export function useOfflineSync(
  scope: OfflineScope | null,
  refreshCatalog: () => Promise<boolean>,
) {
  const [counts, setCounts] = useState(emptyState);
  const [operations, setOperations] = useState<OfflineOperation[]>([]);
  const [review, setReview] = useState<OfflineOperation[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runningRef = useRef<Promise<number> | null>(null);
  const mountedRef = useRef(false);

  const refresh = useCallback(async () => {
    if (!scope) return;

    let operations;
    try {
      operations = await getQueuedOperations(scope);
    } catch {
      if (mountedRef.current) setError("Yerel satış kuyruğu okunamadı.");
      return;
    }

    if (!mountedRef.current) return;

    setOperations(operations);
    setReview(operations.filter((operation) => operation.status === "CONFLICT" || operation.status === "FAILED"));
    const lastSuccess = operations.map((operation) => operation.syncedAt)
      .filter((time): time is string => !!time && Number.isFinite(Date.parse(time))).sort().at(-1);
    setLastSyncAt(lastSuccess ?? null);
    setCounts({
      pending: operations.filter(
        (op) => op.status === "PENDING",
      ).length,
      syncing: operations.filter(
        (op) => op.status === "SYNCING",
      ).length,
      failed: operations.filter(
        (op) => op.status === "FAILED",
      ).length,
      conflicts: operations.filter(
        (op) => op.status === "CONFLICT",
      ).length,
      synced: operations.filter(
        (op) => op.status === "SYNCED",
      ).length,
    });
  }, [scope]);

  const synchronize = useCallback(async () => {
    if (!scope || !navigator.onLine) {
      return 0;
    }
    if (runningRef.current) return runningRef.current;
    const run = async () => {
      setIsSyncing(true);
      setError(null);

      try {
        const synced = await syncPendingSales(scope);

        const operations = await getQueuedOperations(scope);

        const noUnsettledOperations = operations.every(
          (operation) => operation.status === "SYNCED" || operation.status === "CONFLICT",
        );

        const needsReconciliation = operations.some(
          (operation) =>
            operation.status === "SYNCED" &&
            !operation.catalogReconciledAt,
        );

        if (
          navigator.onLine &&
          noUnsettledOperations &&
          needsReconciliation
        ) {
          const reconciled = await refreshCatalog();

          if (!reconciled && mountedRef.current) {
            setError(
              "Satışlar aktarıldı ancak katalog mutabakatı tamamlanamadı. Yeniden denenecek.",
            );
          }
        }

        if (mountedRef.current && synced > 0) {
          setLastSyncAt(new Date().toISOString());
        }

        return synced;
      } catch {
        if (mountedRef.current) {
          setError("Senkronizasyon tamamlanamadı.");
        }

        return 0;
      } finally {
        if (mountedRef.current) {
          setIsSyncing(false);
          await refresh();
        }
        runningRef.current = null;
      }
    };
    runningRef.current = run();
    return runningRef.current;
  }, [scope, refresh, refreshCatalog]);

  useEffect(() => {
    mountedRef.current = true;

    if (!scope) {
      return () => {
        mountedRef.current = false;
      };
    }

    void refresh().then(() => {
      if (mountedRef.current && navigator.onLine) {
        void synchronize();
      }
    });

    function handleOnline() {
      void synchronize();
    }

    function handleFocus() {
      void refresh();

      if (navigator.onLine) {
        void synchronize();
      }
    }

    function handleVisibility() {
      if (document.visibilityState === "visible") {
        void refresh();

        if (navigator.onLine) {
          void synchronize();
        }
      }
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("focus", handleFocus);
    document.addEventListener(
      "visibilitychange",
      handleVisibility,
    );

    const interval = window.setInterval(() => {
      void refresh();

      if (navigator.onLine) {
        void synchronize();
      }
    }, 15000);

    return () => {
      mountedRef.current = false;

      window.removeEventListener("online", handleOnline);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener(
        "visibilitychange",
        handleVisibility,
      );

      window.clearInterval(interval);
    };
  }, [scope, refresh, synchronize]);

  // These arrays drive the POS stock/catalog indexes. Keep their references
  // stable on unrelated input renders, but always re-filter on a scope change.
  const scopedOperations = useMemo(() => filterScopedRecords(operations, scope), [operations, scope]);
  const scopedReview = useMemo(() => filterScopedRecords(review, scope), [review, scope]);

  return {
    operations: scopedOperations,
    review: scopedReview,
    counts: scope ? counts : emptyState,
    unsyncedCount: scope ? counts.pending +
      counts.syncing +
      counts.failed +
      counts.conflicts : 0,
    isSyncing,
    lastSyncAt,
    error,
    refresh,
    synchronize,
  };
}
