import { expect, it } from "vitest";
import { breakEven, monthWindow } from "../../src/lib/monthly-plan";

it("uses Istanbul month boundaries and a conservative break-even estimate", () => {
  expect(monthWindow("2026-01")).toEqual({ previous: "2025-12",
    start: new Date("2025-12-31T21:00:00Z"), end: new Date("2026-01-31T21:00:00Z") });
  expect(monthWindow("2026-13")).toBeNull();
  expect(breakEven("100", "30")).toBe("333.34");
  expect(breakEven("0", "30")).toBeNull();
  expect(breakEven("100")).toBeNull();
});
