import { describe, expect, it } from "vitest";
import { normalizeWasteReason } from "../../src/lib/waste-reasons";

describe("waste reason mapping", () => {
  it("preserves supported accounting reasons while retaining exact loss/theft detail", () => {
    expect(normalizeWasteReason("WASTE:THEFT", "Kontrol edildi")).toEqual({ reason: "WASTE", note: "[ZAYI:THEFT] Hırsızlık — Kontrol edildi" });
    expect(normalizeWasteReason("WASTE:BREAKAGE", "").reason).toBe("DAMAGED");
    expect(normalizeWasteReason("WASTE:EXPIRED", "").reason).toBe("EXPIRED");
    expect(normalizeWasteReason("DAMAGED", " Eski form ")).toEqual({ reason: "DAMAGED", note: "Eski form" });
  });
  it("requires explanation for other waste, rejects unsupported subtypes and enforces the stored-note limit", () => {
    expect(() => normalizeWasteReason("WASTE:OTHER", "")).toThrow("NOTE_REQUIRED");
    expect(() => normalizeWasteReason("WASTE:UNKNOWN", "")).toThrow("REASON_REQUIRED");
    expect(() => normalizeWasteReason("WASTE:LOSS", "x".repeat(300))).toThrow("NOTE_TOO_LONG");
  });
});
