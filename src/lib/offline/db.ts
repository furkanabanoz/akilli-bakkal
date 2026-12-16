import Dexie, { type Table } from "dexie";
import type { OfflineOperation } from "./types";

class OfflineDatabase extends Dexie {
  operations!: Table<OfflineOperation, string>;

  constructor() {
    super("akilli-bakkal-offline");

    this.version(1).stores({
      operations:
        "id, [storeId+userId+deviceId], " +
        "[storeId+userId+deviceId+status], " +
        "status, createdAt, nextRetryAt",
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
