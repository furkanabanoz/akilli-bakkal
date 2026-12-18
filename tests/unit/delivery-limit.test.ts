import { expect, it } from "vitest";
import { withinDeliveryLimit } from "../../src/lib/delivery-limit";

it("checks package counts against the remaining base quantity", () => {
  expect(withinDeliveryLimit("2", "PIECE", "12", "6")).toBe(true);
  expect(withinDeliveryLimit("2", "PIECE", "11", "6")).toBe(false);
  expect(withinDeliveryLimit("1.5", "PIECE", "12", "6")).toBe(false);
});

it("allows partial weights and rejects closed or invalid lines", () => {
  expect(withinDeliveryLimit("0,125", "KG", "0.126")).toBe(true);
  expect(withinDeliveryLimit("0,127", "KG", "0.126")).toBe(false);
  expect(withinDeliveryLimit("1", "PIECE", "0")).toBe(false);
  for (const raw of ["", "0", "-1", "NaN", "1.5", "1e2"])
    expect(withinDeliveryLimit(raw, "PIECE", "100")).toBe(false);
});
