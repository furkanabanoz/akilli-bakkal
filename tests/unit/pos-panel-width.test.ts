import { describe, expect, it } from "vitest";
import { clampPosCartWidth, parsePosCartWidth, posCartWidthFromPointer } from "@/lib/pos-panel-width";

describe("POS card/catalog sizing", () => {
  it("uses the default for missing, empty or corrupted preferences", () => {
    for (const value of [null, "", " ", "bad", "Infinity", "NaN"]) expect(parsePosCartWidth(value)).toBe(60);
  });
  it("bounds stored and keyboard ratios", () => {
    expect(parsePosCartWidth("66")).toBe(66);
    expect(clampPosCartWidth(90)).toBe(78);
    expect(clampPosCartWidth(-10)).toBe(35);
    expect(clampPosCartWidth(61.6)).toBe(62);
  });
  it("tracks the pointer without jumping when grabbed off the panel edge", () => {
    expect(posCartWidthFromPointer(590, 100, 800, 10)).toBe(60);
    expect(posCartWidthFromPointer(670, 100, 800, 10)).toBe(70);
    expect(posCartWidthFromPointer(1000, 100, 800, 10)).toBe(78);
    expect(posCartWidthFromPointer(100, 100, 800, 10)).toBe(35);
    expect(posCartWidthFromPointer(300, 100, 0, 10)).toBe(60);
  });
});
