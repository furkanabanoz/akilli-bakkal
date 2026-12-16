import { getOfflineDeviceId } from "./device";
import type { OfflineScope } from "./types";

export function createOfflineScope(
  storeId: string,
  userId: string,
): OfflineScope {
  if (!storeId.trim() || !userId.trim()) {
    throw new Error("INVALID_OFFLINE_SCOPE");
  }

  return {
    storeId,
    userId,
    deviceId: getOfflineDeviceId(),
  };
}

export function getScopeKey(
  scope: OfflineScope,
): [string, string, string] {
  return [
    scope.storeId,
    scope.userId,
    scope.deviceId,
  ];
}

export function belongsToScope(
  record: OfflineScope,
  scope: OfflineScope,
): boolean {
  return (
    record.storeId === scope.storeId &&
    record.userId === scope.userId &&
    record.deviceId === scope.deviceId
  );
}
