import type { OfflineOperation } from "./types";
import type { ScopedOfflineSaleRequest } from "./sale-types";

export async function sendOfflineSale(
  operation: OfflineOperation,
): Promise<Response> {
  if (
    operation.type !== "SALE" ||
    !operation.cashSessionId
  ) {
    throw new Error("INVALID_OFFLINE_SALE_OPERATION");
  }

  const body: ScopedOfflineSaleRequest = {
    storeId: operation.storeId,
    userId: operation.userId,
    deviceId: operation.deviceId,
    idempotencyKey: operation.id,
    cashSessionId: operation.cashSessionId,
    payload: operation.payload as ScopedOfflineSaleRequest["payload"],
  };

  return fetch("/api/offline/sales", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
}

export type SyncResponseStatus =
  | "SYNCED"
  | "RETRY"
  | "AUTH_REQUIRED"
  | "CONFLICT"
  | "REVIEW_REQUIRED";

export function classifySyncResponse(
  status: number,
): SyncResponseStatus {
  if (status >= 200 && status < 300) return "SYNCED";
  if (status === 401 || status === 403) return "AUTH_REQUIRED";
  if (status === 409) return "CONFLICT";

  if (
    status === 408 ||
    status === 425 ||
    status === 429 ||
    status >= 500
  ) {
    return "RETRY";
  }

  return "REVIEW_REQUIRED";
}

export function getRetryDelay(attempts: number): number {
  return Math.min(
    300000,
    2000 * 2 ** Math.min(8, Math.max(0, attempts - 1)),
  );
}

export async function readSyncedSaleId(
  response: Response,
): Promise<string> {
  if (!response.ok) {
    throw new Error("SALE_SYNC_NOT_SUCCESSFUL");
  }

  const result = await response.json();

  if (
    !result ||
    result.success !== true ||
    typeof result.saleId !== "string" ||
    result.saleId.trim().length === 0 ||
    result.saleId.length > 200
  ) {
    throw new Error("INVALID_SYNC_RESPONSE");
  }

  return result.saleId;
}

import type { OfflineScope } from "./types";
import {
  getQueuedOperations,
  claimOperation,
  recoverStaleSyncingOperations,
  markOperationSynced,
  markOperationFailed,
  markOperationConflict,
} from "./queue";

export async function syncPendingSales(
  scope: OfflineScope,
): Promise<number> {
  if (!navigator.onLine) return 0;

  // IndexedDB claim transactions also coordinate tabs without Web Locks.
  if (!navigator.locks) return syncClaimedSales(scope);

  return navigator.locks.request(
    `akilli-bakkal-sync:${JSON.stringify([scope.storeId, scope.userId, scope.deviceId])}`,
    { ifAvailable: true },
    (lock) => lock ? syncClaimedSales(scope) : 0,
  );
}

async function syncClaimedSales(scope: OfflineScope): Promise<number> {
  await recoverStaleSyncingOperations(scope);

  let synced = 0;
  const operations = await getQueuedOperations(scope);
  const completed = new Set(
    operations
      .filter((op) => op.status === "SYNCED")
      .map((op) => op.id),
  );

  for (const operation of operations) {
    if (!navigator.onLine) break;
    if (operation.status === "SYNCED") continue;

    if (
      operation.type !== "SALE" ||
      operation.status === "CONFLICT" ||
      operation.status === "SYNCING" ||
      operation.dependsOn.some((id) => !completed.has(id))
    ) continue;

    const claimed = await claimOperation(scope, operation.id);
    if (!claimed) continue;

    try {
      const response = await sendOfflineSale(claimed);
      const status = classifySyncResponse(response.status);

      if (status === "SYNCED") {
        const saleId = await readSyncedSaleId(response);

        if (!await markOperationSynced(scope, claimed.id, saleId, claimed.attempts)) {
          break;
        }

        completed.add(claimed.id);
        synced++;
        continue;
      }

      if (status === "CONFLICT" || status === "REVIEW_REQUIRED") {
        const detail: unknown = await response.json().catch(() => null);
        const reason = detail && typeof detail === "object" && "code" in detail &&
          typeof detail.code === "string" && /^[A-Z_]{1,100}$/.test(detail.code)
          ? detail.code
          : `HTTP_${response.status}`;
        await markOperationConflict(
          scope,
          claimed.id,
          reason,
          "Satış yönetici incelemesi gerektiriyor.",
          claimed.attempts,
        );
        continue;
      } else {
        await markOperationFailed(
          scope,
          claimed.id,
          status,
          "Satış henüz sunucuya aktarılamadı.",
          new Date(
            Date.now() + getRetryDelay(claimed.attempts),
          ).toISOString(),
          claimed.attempts,
        );
      }

      break;
    } catch {
      await markOperationFailed(
        scope,
        claimed.id,
        "SYNC_INTERRUPTED",
        "Bağlantı veya sunucu yanıtı doğrulanamadı.",
        new Date(
          Date.now() + getRetryDelay(claimed.attempts),
        ).toISOString(),
        claimed.attempts,
      );

      break;
    }
  }

  return synced;
}
