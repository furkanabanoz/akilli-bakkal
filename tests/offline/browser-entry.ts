import { getOfflineDb } from "../../src/lib/offline/db";
export { retryOfflineSale } from "../../src/lib/offline/queue";
import { getOfflineDeviceId } from "../../src/lib/offline/device";
import { createOfflineScope } from "../../src/lib/offline/scope";

import {
  enqueueOperation,
  getQueuedOperations,
  countUnsyncedOperations,
  claimOperation,
  markOperationSynced,
  markOperationFailed,
  markOperationConflict,
  recoverStaleSyncingOperations,
} from "../../src/lib/offline/queue";

import {
  getOfflineProducts,
  getOfflineCategories,
  getOfflineCustomers,
  getOfflineSuppliers,
  getOfflineCashSession,
  getOfflineProductByBarcode,
  syncOfflineCatalog,
} from "../../src/lib/offline/catalog";

export {
  getOfflineDb,
  getOfflineDeviceId,
  createOfflineScope,
  enqueueOperation,
  getQueuedOperations,
  countUnsyncedOperations,
  claimOperation,
  markOperationSynced,
  markOperationFailed,
  markOperationConflict,
  recoverStaleSyncingOperations,
  getOfflineProducts,
  getOfflineCategories,
  getOfflineCustomers,
  getOfflineSuppliers,
  getOfflineCashSession,
  getOfflineProductByBarcode,
  syncOfflineCatalog,
};

export {
  sendOfflineSale,
  classifySyncResponse,
  getRetryDelay,
  readSyncedSaleId,
  syncPendingSales,
} from "../../src/lib/offline/sync-engine";

export {
  enqueueOfflineSale,
} from "../../src/lib/offline/queue";

export { recordLocalSale } from "../../src/lib/offline/local-sales";
export { getAvailableOfflineStock } from "../../src/lib/offline/local-stock";
export {
  claimOnlineCheckout,
  readOnlineCheckout,
  updateOnlineCheckout,
} from "../../src/lib/offline/online-checkout";
export {
  savePersonalProfile, unlockPersonalProfile, verifyGrant, sealPersonalSale,
} from "../../src/lib/offline/personal-profile";
export { recordPersonalSale } from "../../src/lib/offline/personal-sales";
export { syncSealedSales, refreshPersonalAuthorization } from "../../src/lib/offline/personal-sync";
