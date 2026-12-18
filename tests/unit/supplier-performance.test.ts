import { expect, it } from "vitest";
import { supplierPerformance } from "../../src/lib/supplier-performance";

const approvedAt = new Date("2026-12-17T21:00:00Z");
const expectedAt = new Date("2026-12-18T00:00:00Z");
const receipt = (time: string) => ({ purchase: { createdAt: new Date(time) } });

it("uses the last invoice and the Istanbul calendar day", () => {
  const early = receipt("2026-12-18T20:59:59Z");
  const late = receipt("2026-12-18T21:00:00Z");
  expect(supplierPerformance([
    { approvedAt, expectedAt, receipts: [late, early] },
    { approvedAt, expectedAt, receipts: [early] },
    { approvedAt, expectedAt: null, receipts: [late] },
  ])).toMatchObject({ timed: 3, dated: 2, onTime: 1, averageDays: expect.closeTo(1, 5) });
});

it("does not invent a duration for missing or reversed records", () => {
  expect(supplierPerformance([
    { approvedAt, expectedAt, receipts: [] },
    { approvedAt, expectedAt, receipts: [receipt("2026-12-01")] },
    { approvedAt: null, expectedAt, receipts: [receipt("2026-12-18")] },
  ])).toEqual({ timed: 0, dated: 0, onTime: 0, averageDays: null });
});
