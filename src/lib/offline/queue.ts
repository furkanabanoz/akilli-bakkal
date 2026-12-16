import { getOfflineDb } from "./db";
import { getScopeKey } from "./scope";
import type {
  OfflineScope,
  OfflineOperation,
  OfflineOperationType,
} from "./types";

export async function enqueueOperation(
  scope: OfflineScope,
  type: OfflineOperationType,
  payload: unknown,
  options: {
    cashSessionId?: string;
    dependsOn?: string[];
  } = {},
): Promise<OfflineOperation> {
  const db = getOfflineDb();
  const now = new Date().toISOString();

  const operation: OfflineOperation = {
    ...scope,
    id: crypto.randomUUID(),
    type,
    payload,
    status: "PENDING",
    schemaVersion: 1,
    cashSessionId: options.cashSessionId ?? null,
    dependsOn: options.dependsOn ?? [],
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

  await db.operations.add(operation);

  return operation;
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

export async function countUnsyncedOperations(
  scope: OfflineScope,
): Promise<number> {
  const operations = await getQueuedOperations(scope);

  return operations.filter(
    (operation) => operation.status !== "SYNCED",
  ).length;
}
