import { describe, expect, it } from "vitest";
import { queueReservationKey, queueReservationsFromKey } from "../../src/lib/offline/queue-reservations";
import type { OfflineOperation } from "../../src/lib/offline/types";
import { createPosCatalogSearch } from "../../src/lib/pos-catalog-search";

const now = "2026-12-28T00:00:00Z";
function operation(id: string, status: OfflineOperation["status"], quantity: number, extra: Partial<OfflineOperation> = {}): OfflineOperation {
  return { id, storeId: "s", userId: "u", deviceId: "d", type: "SALE", status,
    payload: { items: [{ productId: "p", quantity }] }, schemaVersion: 1, cashSessionId: "c", dependsOn: [], attempts: 0,
    createdAt: now, updatedAt: now, lastAttemptAt: null, nextRetryAt: null, syncedAt: null, serverId: null,
    errorCode: null, errorMessage: null, ...extra };
}

describe("effective queue stock reservations", () => {
  it("does not invalidate on an identical poll, reorder, retry metadata or a non-sale change", () => {
    const a = operation("a", "PENDING", 0.1), b = operation("b", "SYNCING", 0.2);
    const key = queueReservationKey([a, b], false);
    expect(queueReservationsFromKey(key).get("p")?.toString()).toBe("0.3");
    expect(queueReservationKey([{ ...b, attempts: 1 }, { ...a, status: "FAILED", errorMessage: "retry" },
      operation("c", "PENDING", 8, { type: "PURCHASE" })], false)).toBe(key);
    expect(queueReservationKey([{ ...a, payload: { items: [{ productId: "p", quantity: 1 }] } }, b], false)).not.toBe(key);
  });
  it("preserves existing sync, conflict and offline reconciliation rules", () => {
    const pending = operation("a", "CONFLICT", 1), synced = operation("b", "SYNCED", 2);
    const reconciled = operation("c", "SYNCED", 3, { catalogReconciledAt: now });
    const qty = (offline: boolean) => queueReservationsFromKey(queueReservationKey([pending, synced, reconciled], offline)).get("p")?.toString();
    expect(qty(false)).toBe("1");
    expect(qty(true)).toBe("3");
    expect(queueReservationKey([reconciled], true)).toBe("[]");
    expect(queueReservationKey([operation("bad", "PENDING", 1, { payload: null })], true)).toBe("[]");
  });
});

describe("snapshot-scoped POS search", () => {
  const apple = { id: "a", name: "IŞIK İNCİR", barcode: "ABC123", allBarcodes: ["SECONDARY"], packageBarcodes: [{ barcode: "PACK6" }], category: "Meyve" };
  const other = { id: "b", name: "Işık", barcode: " ", category: "Kategorisiz" };
  const empty = { id: "c", name: "İncir", barcode: "", allBarcodes: ["OTHER"], category: "Meyve" };
  const list = [apple, other, empty];
  it("preserves Turkish casing, exact categories, order, partial barcode and package search", () => {
    const search = createPosCatalogSearch(list);
    expect(search("  ışık ", "Tümü", false)).toEqual([apple, other]);
    expect(search("İNCİR", "Meyve", false)).toEqual([apple, empty]);
    expect(search("abc", "Tümü", false)).toEqual([apple]);
    expect(search("SECOND", "Meyve", false)).toEqual([apple]);
    expect(search("PACK6", "Meyve", false)).toEqual([apple]);
    expect(search("pack6", "Kategorisiz", false)).toEqual([]);
    expect(search("", "Tümü", true)).toEqual([other]);
    expect(search("", "Tümü", false)).toEqual(list);
    expect(search("ışık", "Tümü", false)[0]).toBe(apple);
  });
  it("normalizes names lazily and once for repeated queries within a snapshot", () => {
    let nameReads = 0;
    const counted = { ...apple, get name() { nameReads++; return apple.name; } };
    const search = createPosCatalogSearch([counted]);
    expect(search("", "Tümü", false)).toEqual([counted]);
    expect(nameReads).toBe(0);
    expect(search("ışık", "Tümü", false)).toHaveLength(1);
    expect(search("inc", "Tümü", false)).toHaveLength(1);
    expect(search("pack", "Tümü", false)).toHaveLength(1);
    expect(nameReads).toBe(1);
  });
  it("never reuses a stale normalized name across different catalog snapshots", () => {
    expect(createPosCatalogSearch(list)("ışık", "Tümü", false)).toEqual([apple, other]);
    const changed = { ...apple, name: "Yeni ürün", barcode: "NEW" };
    const search = createPosCatalogSearch([changed]);
    expect(search("ışık", "Tümü", false)).toEqual([]);
    expect(search("NEW", "Tümü", false)).toEqual([changed]);
  });
});
