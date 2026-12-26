import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { choosePurchaseOptions } from "@/lib/smart-assistant/decision";

const valid = {
  id: "a", net: "10", gross: "12",
  critical: true, priority: 8,
};

describe("Assistant decision safety", () => {
  it.each(["invalid", "NaN", "Infinity", "-1", "0"])(
    "rejects invalid net cost %s", net => {
      const options = choosePurchaseOptions([{ ...valid, net }], null, null);
      expect(options).toHaveLength(3);
      expect(options.every(o => o.ids.length === 0)).toBe(true);
    }
  );

  it.each(["invalid", "NaN", "Infinity", "-1", "0", "9"])(
    "rejects invalid gross cost %s", gross => {
      const options = choosePurchaseOptions([{ ...valid, gross }], null, null);
      expect(options.every(o => o.ids.length === 0)).toBe(true);
    }
  );

  it.each(["NaN", "Infinity", "-1"])(
    "blocks invalid limits %s", value => {
      const limit = new Decimal(value);
      for (const options of [
        choosePurchaseOptions([valid], limit, null),
        choosePurchaseOptions([valid], null, limit),
      ]) {
        expect(options).toHaveLength(3);
        expect(options.every(o => o.ids.length === 0)).toBe(true);
      }
    }
  );

  it("excludes duplicate product identities", () => {
    const options = choosePurchaseOptions([valid, valid], null, null);
    expect(options.every(o => o.ids.length === 0)).toBe(true);
  });

  it("excludes unknown gross cost when cash is limited", () => {
    const options = choosePurchaseOptions(
      [{ ...valid, gross: null }], null, new Decimal(100)
    );
    expect(options.every(o => o.ids.length === 0)).toBe(true);
  });

  it("preserves valid exact-limit purchases", () => {
    const options = choosePurchaseOptions(
      [valid], new Decimal(10), new Decimal(12)
    );
    expect(options.every(o => o.ids.includes("a"))).toBe(true);
  });
});


it("rejects duplicate identities outside the shortlist", () => {
  const candidates = [
    valid,
    ...Array.from({ length: 7 }, (_, i) => ({
      ...valid, id: "other-" + i,
    })),
    valid,
  ];
  const options = choosePurchaseOptions(candidates, null, null);
  expect(options.every(o => !o.ids.includes("a"))).toBe(true);
  expect(options[1].ids).toHaveLength(7);
});

it("considers affordable critical rows beyond the eighth and respects both limits", () => {
  const candidates = Array.from({ length: 36 }, (_, i) => ({
    ...valid, id: String(i), net: i < 32 ? "100" : "10", gross: i < 32 ? "120" : "12",
  }));
  const options = choosePurchaseOptions(candidates, new Decimal(25), new Decimal(24));
  for (const option of options) {
    expect(option.ids).toHaveLength(2);
    expect(option.ids.every(id => Number(id) >= 32)).toBe(true);
    expect(option.gross?.toString()).toBe("24");
  }
});
