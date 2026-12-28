import { describe, expect, it } from "vitest";
import { draftReservationKey, draftReservationsFromKey } from "../../src/lib/offline/draft-reservations";
import { filterScopedRecords } from "../../src/lib/offline/scope";

const active = { id: "active", items: [{ productId: "p1", quantity: 5 }] };
const held = { id: "held", items: [{ productId: "p2", quantity: 2 }, { productId: "p1", quantity: 0.1 }] };
const uncertain = { id: "uncertain", items: [{ productId: "p1", quantity: 0.2 }] };

describe("POS reservation invalidation key", () => {
  it("ignores active basket and reordering; retains exact Decimal quantities for all other drafts", () => {
    const key = draftReservationKey([active, held, uncertain], active.id);
    expect(draftReservationsFromKey(key)).toEqual({ p1: "0.3", p2: "2" });
    const editedActive = { ...active, items: [{ productId: "another", quantity: 10 }] };
    const reorderedHeld = { ...held, items: [...held.items].reverse() };
    expect(draftReservationKey([uncertain, reorderedHeld, editedActive], active.id)).toBe(key);
  });
  it("changes after other quantities, closing held drafts, or selecting a different active basket", () => {
    const key = draftReservationKey([active, held, uncertain], active.id);
    const editedHeld = { ...held, items: [{ productId: "p2", quantity: 3 }] };
    expect(draftReservationKey([active, editedHeld, uncertain], active.id)).not.toBe(key);
    expect(draftReservationsFromKey(draftReservationKey([active, uncertain], active.id))).toEqual({ p1: "0.2" });
    expect(draftReservationsFromKey(draftReservationKey([active, held, uncertain], held.id))).toEqual({ p1: "5.2" });
  });
  it("has an identical empty key for no held items regardless of active edit", () => {
    expect(draftReservationKey([], undefined)).toBe("[]");
    expect(draftReservationKey([active], active.id)).toBe("[]");
    expect(draftReservationsFromKey("[]")).toEqual({});
  });
});

describe("POS queue scope selector", () => {
  it("preserves order and record identity only within the exact store, user and device", () => {
    const scope = { storeId: "s", userId: "u", deviceId: "d" };
    const first = { ...scope, id: "first" };
    const second = { ...scope, id: "second" };
    const wrongStore = { ...scope, storeId: "s2", id: "different-store" };
    const wrongUser = { ...scope, userId: "u2", id: "different-user" };
    const wrongDevice = { ...scope, deviceId: "d2", id: "different-device" };
    const records = [wrongStore, first, wrongUser, second, wrongDevice];
    const selected = filterScopedRecords(records, scope);
    expect(selected).toEqual([first, second]);
    expect(selected[0]).toBe(first);
    expect(selected[1]).toBe(second);
    expect(filterScopedRecords(records, wrongUser)).toEqual([wrongUser]);
    expect(filterScopedRecords(records, null)).toEqual([]);
  });
});
