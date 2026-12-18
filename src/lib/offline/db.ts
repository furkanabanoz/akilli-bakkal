import Dexie, { type Table } from "dexie";
import type { OfflineOperation } from "./types";
import type { OnlineCheckout } from "./online-checkout";
import type { DraftWorkspace } from "./sale-drafts";
import type { RecoverySession } from "./recovery-session";
import type { PersonalProfile, SealedOperation } from "./personal-profile";
import type {
  OfflineProduct,
  OfflineCategory,
  OfflineCustomer,
  OfflineSupplier,
  OfflineCashSession,
} from "./catalog-types";

class OfflineDatabase extends Dexie {
  operations!: Table<OfflineOperation, string>;
  onlineCheckouts!: Table<OnlineCheckout, [string, string]>;
  saleDrafts!: Table<DraftWorkspace, [string, string, string]>;
  offlineSessionState!: Table<RecoverySession, string>;
  posFavorites!: Table<{ storeId: string; productIds: string[] }, string>;
  posPaymentAttempts!: Table<{ storeId: string; userId: string; id: string;
    fields: Record<string, string>; owner: string | null; leaseUntil: number }, [string, string]>;
  personalProfiles!: Table<PersonalProfile, string>;
  sealedOperations!: Table<SealedOperation, string>;
  deviceBindings!: Table<{ id: string; privateKey: CryptoKey; publicKey: string }, string>;
  deviceActiveUsers!: Table<{ id: string; profileId: string; token: string }, string>;
  personalReservations!: Table<{ id: string; deviceId: string; storeId: string;
    productId: string; quantity: string }, string>;
  products!: Table<OfflineProduct, [string, string, string, string]>;
  categories!: Table<OfflineCategory, [string, string, string, string]>;
  customers!: Table<OfflineCustomer, [string, string, string, string]>;
  suppliers!: Table<OfflineSupplier, [string, string, string, string]>;
  cashSessions!: Table<OfflineCashSession, [string, string, string, string]>;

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

    this.version(3).stores({
      catalogMigration: "++key",
    }).upgrade(async (tx) => {
      for (const name of ["products", "categories", "customers", "suppliers", "cashSessions"]) {
        const records = await tx.table(name).toArray();
        await tx.table("catalogMigration").add({ name, records });
      }
    });

    this.version(4).stores({
      products: null,
      categories: null,
      customers: null,
      suppliers: null,
      cashSessions: null,
    });

    this.version(5).stores({
      products: "[storeId+userId+deviceId+id], [storeId+userId+deviceId], name, updatedAt",
      categories: "[storeId+userId+deviceId+id], [storeId+userId+deviceId], name",
      customers: "[storeId+userId+deviceId+id], [storeId+userId+deviceId], name",
      suppliers: "[storeId+userId+deviceId+id], [storeId+userId+deviceId], name",
      cashSessions: "[storeId+userId+deviceId+id], [storeId+userId+deviceId], openedAt",
    }).upgrade(async (tx) => {
      const backups = await tx.table("catalogMigration").toArray();

      for (const backup of backups) {
        await tx.table(backup.name).bulkPut(backup.records);
      }

      await tx.table("catalogMigration").clear();
    });

    this.version(6).stores({
      catalogMigration: null,
    });

    this.version(7).stores({
      onlineCheckouts: "[storeId+userId]",
    });
    this.version(8).stores({
      personalProfiles: "id, [storeId+userId+deviceId], deviceId",
      sealedOperations: "id, deviceId, profileId, status",
      deviceBindings: "id",
      deviceActiveUsers: "id",
      personalReservations: "id, [storeId+deviceId]",
    });
    this.version(9).stores({
      saleDrafts: "[storeId+userId+deviceId]",
    });
    this.version(10).stores({
      posFavorites: "storeId",
      posPaymentAttempts: "[storeId+userId]",
    });
    this.version(11).stores({ offlineSessionState: "id" });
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
