import Dexie, { type Table } from "dexie";
import type { OfflineOperation } from "./types";
import type {
  OfflineProduct,
  OfflineCategory,
  OfflineCustomer,
  OfflineSupplier,
  OfflineCashSession,
} from "./catalog-types";

class OfflineDatabase extends Dexie {
  operations!: Table<OfflineOperation, string>;
  products!: Table<OfflineProduct, string>;
  categories!: Table<OfflineCategory, string>;
  customers!: Table<OfflineCustomer, string>;
  suppliers!: Table<OfflineSupplier, string>;
  cashSessions!: Table<OfflineCashSession, string>;

  constructor() {
    super("akilli-bakkal-offline");

    this.version(1).stores({
      operations:
        "id, [storeId+userId+deviceId], " +
        "[storeId+userId+deviceId+status], " +
        "status, createdAt, nextRetryAt",
    });

    this.version(2).stores({
      operations:
        "id, [storeId+userId+deviceId], " +
        "[storeId+userId+deviceId+status], " +
        "status, createdAt, nextRetryAt",

      products:
        "id, [storeId+userId+deviceId], " +
        "[storeId+userId+deviceId+active], name, updatedAt",

      categories:
        "id, [storeId+userId+deviceId], name",

      customers:
        "id, [storeId+userId+deviceId], " +
        "[storeId+userId+deviceId+active], name",

      suppliers:
        "id, [storeId+userId+deviceId], " +
        "[storeId+userId+deviceId+active], name",

      cashSessions:
        "id, [storeId+userId+deviceId], openedAt",
    });
  }
}

let database: OfflineDatabase | undefined;

export function getOfflineDb(): OfflineDatabase {
  if (
    typeof window === "undefined" ||
    !window.indexedDB
  ) {
    throw new Error("OFFLINE_DATABASE_UNAVAILABLE");
  }

  database ??= new OfflineDatabase();

  return database;
}
