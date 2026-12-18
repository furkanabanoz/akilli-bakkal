import { getOfflineDb } from "./db";
import type { OfflineSalePayload } from "./sale-types";
import { belongsToScope, getScopeKey } from "./scope";
import type {
  OfflineScope,
  OfflineOperation,
  OfflineOperationType,
} from "./types";

function serializeForComparison(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(serializeForComparison).join(",")}]`;
  }

  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b));

    return `{${entries.map(([key, item]) =>
      `${JSON.stringify(key)}:${serializeForComparison(item)}`
    ).join(",")}}`;
  }

  return JSON.stringify(value) ?? "undefined";
}

export async function enqueueOperation(
  scope: OfflineScope,
  type: OfflineOperationType,
  payload: unknown,
  options: {
    id?: string;
    cashSessionId?: string;
    dependsOn?: string[];
  } = {},
): Promise<OfflineOperation> {
  const db = getOfflineDb();
  const now = new Date().toISOString();
  const dependencies = [...new Set(options.dependsOn ?? [])].sort();

  const operation: OfflineOperation = {
    ...scope,
    id: options.id ?? crypto.randomUUID(),
    type,
    payload,
    status: "PENDING",
    schemaVersion: 1,
    cashSessionId: options.cashSessionId ?? null,
    dependsOn: dependencies,
    attempts: 0,
    createdAt: now,
    updatedAt: now,
    lastAttemptAt: null,
    nextRetryAt: null,
    syncedAt: null,
    serverId: null,
    errorCode: null,
    errorMessage: null,
  };

  return db.transaction("rw", db.operations, async () => {
    const existing = await db.operations.get(operation.id);

    if (existing) {
      const sameOperation =
        belongsToScope(existing, scope) &&
        existing.type === type &&
        existing.schemaVersion === operation.schemaVersion &&
        existing.cashSessionId === operation.cashSessionId &&
        serializeForComparison(existing.payload) ===
          serializeForComparison(payload) &&
        serializeForComparison([...existing.dependsOn].sort()) ===
          serializeForComparison(dependencies);

      if (!sameOperation) {
        throw new Error("OFFLINE_OPERATION_ID_CONFLICT");
      }

      return existing;
    }

    await db.operations.add(operation);
    return operation;
  });
}

export async function getQueuedOperations(
  scope: OfflineScope,
): Promise<OfflineOperation[]> {
  return getOfflineDb()
    .operations
    .where("[storeId+userId+deviceId]")
    .equals(getScopeKey(scope))
    .sortBy("createdAt");
}

export async function retryOfflineSale(scope: OfflineScope, id: string, expectedAttempt: number): Promise<boolean> {
  const db = getOfflineDb();
  return db.transaction("rw", db.operations, async () => {
    const operation = await db.operations.get(id);
    if (!operation || !belongsToScope(operation, scope) || operation.type !== "SALE" ||
      !["FAILED", "CONFLICT"].includes(operation.status) || operation.attempts !== expectedAttempt) return false;
    // Keep the original payload, cash session, creator and idempotency key.
    // The server must validate the exact same sale again, without any override.
    await db.operations.update(id, { status: "PENDING", nextRetryAt: null,
      updatedAt: new Date().toISOString(), errorCode: null,
      errorMessage: "Orijinal işlem yeniden sunucuda doğrulanacak." });
    return true;
  });
}

export async function countUnsyncedOperations(
  scope: OfflineScope,
): Promise<number> {
  const operations = await getQueuedOperations(scope);

  return operations.filter(
    (operation) => operation.status !== "SYNCED",
  ).length;
}

export async function claimOperation(
  scope: OfflineScope,
  operationId: string,
): Promise<OfflineOperation | null> {
  const db = getOfflineDb();
  let claimed: OfflineOperation | null = null;
  const now = new Date();

  await db.transaction("rw", db.operations, async () => {
    const operation = await db.operations.get(operationId);

    if (
      !operation ||
      !belongsToScope(operation, scope) ||
      !["PENDING", "FAILED"].includes(operation.status) ||
      (operation.nextRetryAt !== null &&
        Date.parse(operation.nextRetryAt) > now.getTime())
    ) {
      return;
    }

    const updated: OfflineOperation = {
      ...operation,
      status: "SYNCING",
      attempts: operation.attempts + 1,
      lastAttemptAt: now.toISOString(),
      updatedAt: now.toISOString(),
      nextRetryAt: null,
      errorCode: null,
      errorMessage: null,
    };

    await db.operations.put(updated);
    claimed = updated;
  });

  return claimed;
}

export async function markOperationSynced(
  scope: OfflineScope,
  operationId: string,
  serverId: string,
  expectedAttempt?: number,
): Promise<boolean> {
  if (!serverId.trim()) return false;

  const db = getOfflineDb();
  let updated = false;

  await db.transaction("rw", db.operations, async () => {
    const operation = await db.operations.get(operationId);

    if (
      !operation ||
      !belongsToScope(operation, scope) ||
      operation.status !== "SYNCING" ||
      (expectedAttempt !== undefined && operation.attempts !== expectedAttempt)
    ) {
      return;
    }

    await db.operations.update(operationId, {
      status: "SYNCED",
      serverId,
      syncedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      errorCode: null,
      errorMessage: null,
    });

    updated = true;
  });

  return updated;
}

export async function markOperationFailed(
  scope: OfflineScope,
  operationId: string,
  errorCode: string,
  errorMessage: string,
  nextRetryAt: string | null = null,
  expectedAttempt?: number,
): Promise<boolean> {
  return updateOperationStatus(
    scope,
    operationId,
    "FAILED",
    errorCode,
    errorMessage,
    nextRetryAt,
    expectedAttempt,
  );
}

export async function markOperationConflict(
  scope: OfflineScope,
  operationId: string,
  errorCode: string,
  errorMessage: string,
  expectedAttempt?: number,
): Promise<boolean> {
  return updateOperationStatus(
    scope,
    operationId,
    "CONFLICT",
    errorCode,
    errorMessage,
    null,
    expectedAttempt,
  );
}

async function updateOperationStatus(
  scope: OfflineScope,
  operationId: string,
  status: "FAILED" | "CONFLICT",
  errorCode: string,
  errorMessage: string,
  nextRetryAt: string | null,
  expectedAttempt?: number,
): Promise<boolean> {
  const db = getOfflineDb();
  let updated = false;

  await db.transaction("rw", db.operations, async () => {
    const operation = await db.operations.get(operationId);

    if (
      !operation ||
      !belongsToScope(operation, scope) ||
      operation.status !== "SYNCING" ||
      (expectedAttempt !== undefined && operation.attempts !== expectedAttempt)
    ) {
      return;
    }

    await db.operations.update(operationId, {
      status,
      errorCode: errorCode.slice(0, 100),
      errorMessage: errorMessage.slice(0, 500),
      nextRetryAt,
      updatedAt: new Date().toISOString(),
    });

    updated = true;
  });

  return updated;
}

export async function recoverStaleSyncingOperations(
  scope: OfflineScope,
  staleAfterMs = 120000,
): Promise<number> {
  if (!Number.isSafeInteger(staleAfterMs) || staleAfterMs < 1000) {
    throw new Error("INVALID_STALE_TIMEOUT");
  }

  const db = getOfflineDb();
  const cutoff = Date.now() - staleAfterMs;
  let recovered = 0;

  await db.transaction("rw", db.operations, async () => {
    const operations = await db.operations
      .where("[storeId+userId+deviceId]")
      .equals(getScopeKey(scope))
      .toArray();

    for (const operation of operations) {
      if (
        operation.status !== "SYNCING" ||
        Date.parse(operation.updatedAt) > cutoff
      ) {
        continue;
      }

      await db.operations.update(operation.id, {
        status: "PENDING",
        updatedAt: new Date().toISOString(),
        nextRetryAt: null,
        errorCode: "INTERRUPTED_SYNC",
        errorMessage: "Önceki senkronizasyon tamamlanamadı.",
      });

      recovered++;
    }
  });

  return recovered;
}

export async function enqueueOfflineSale(
  scope: OfflineScope,
  payload: OfflineSalePayload,
  cashSessionId: string,
  operationId?: string,
): Promise<OfflineOperation> {
  if (!cashSessionId.trim()) {
    throw new Error("OFFLINE_CASH_SESSION_REQUIRED");
  }

  if (
    operationId !== undefined &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationId)
  ) {
    throw new Error("INVALID_OFFLINE_OPERATION_ID");
  }

  if (
    !payload.items.length ||
    payload.items.length > 100
  ) {
    throw new Error("INVALID_OFFLINE_SALE_ITEMS");
  }

  return enqueueOperation(
    scope,
    "SALE",
    payload,
    { cashSessionId, id: operationId },
  );
}
