export type OfflineSyncStatus =
  | "PENDING"
  | "SYNCING"
  | "SYNCED"
  | "FAILED"
  | "CONFLICT";

export type OfflineOperationType =
  | "SALE"
  | "SALE_RETURN"
  | "PURCHASE"
  | "CUSTOMER_PAYMENT"
  | "SUPPLIER_PAYMENT"
  | "EXPENSE"
  | "CASH_ADJUSTMENT"
  | "STOCK_IN"
  | "STOCK_OUT"
  | "STOCK_COUNT"
  | "PRODUCT_CREATE"
  | "PRODUCT_UPDATE"
  | "CUSTOMER_CREATE"
  | "CUSTOMER_UPDATE"
  | "SUPPLIER_CREATE"
  | "SUPPLIER_UPDATE";

export interface OfflineScope {
  storeId: string;
  userId: string;
  deviceId: string;
}

export interface OfflineOperation extends OfflineScope {
  id: string;
  type: OfflineOperationType;
  status: OfflineSyncStatus;
  payload: unknown;
  schemaVersion: number;
  cashSessionId: string | null;
  dependsOn: string[];
  attempts: number;
  createdAt: string;
  updatedAt: string;
  lastAttemptAt: string | null;
  nextRetryAt: string | null;
  syncedAt: string | null;
  catalogReconciledAt?: string | null;
  serverId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}
