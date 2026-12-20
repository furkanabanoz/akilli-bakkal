import { expect, it } from "vitest";
import { parsePartyOpening } from "../../src/lib/accounting/party-opening-input";

it("normalizes Turkish amount notation and keeps the customer and supplier scopes separate", () => {
  expect(parsePartyOpening("\uFEFFtype;id;balance\r\nCUSTOMER;item-1;12,50\r\nSUPPLIER;item-1;0"))
    .toEqual([{ type: "CUSTOMER", id: "item-1", balance: "12.50" }, { type: "SUPPLIER", id: "item-1", balance: "0.00" }]);
});

it("rejects duplicates, invalid amounts and extra cells before posting", () => {
  expect(() => parsePartyOpening("CUSTOMER;x;1\nCUSTOMER;x;2")).toThrow("mükerrer");
  for (const bad of ["-1", "99.001", "1e2", "=1+2", "1;2"]) {
    expect(() => parsePartyOpening("SUPPLIER;x;" + bad)).toThrow("geçersiz");
  }
});
