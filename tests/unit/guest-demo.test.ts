import { describe, expect, it } from "vitest";
import { demoCart, demoProducts, demoReduce, initialDemo } from "@/lib/guest-demo";

describe("isolated guest demo", () => {
  it("changes only cart before checkout, then clears cart and reconciles integer kuruş, stock and counters", () => {
    const first = initialDemo();
    let state = demoReduce(first, { type: "add", id: "D001" });
    state = demoReduce(state, { type: "add", id: "D001" });
    state = demoReduce(state, { type: "add", id: "D002" });
    expect(demoCart(state)).toMatchObject({ units: 3, total: 9400 });
    expect(state.stock).toEqual(first.stock);
    expect(state.cash).toBe(0);
    state = demoReduce(state, { type: "sale", payment: "CASH" });
    expect(state.stock.D001).toBe(first.stock.D001 - 2);
    expect(state.stock.D002).toBe(first.stock.D002 - 1);
    expect(state).toMatchObject({ cash: 9400, card: 0, saleCount: 1, units: 3 });
    expect(demoCart(state).units).toBe(0);
    expect(demoReduce(state, { type: "sale", payment: "CASH" }).saleCount).toBe(1);
    expect(first.stock.D001).toBe(demoProducts[0].stock);
  });
  it("respects stock, clears without sale, and resets all in-memory state", () => {
    let current = initialDemo();
    for (let n = 0; n < 20; n++) current = demoReduce(current, { type: "add", id: "D005" });
    expect(current.cart.D005).toBe(current.stock.D005);
    const empty = demoReduce(current, { type: "clear" });
    expect(empty.stock).toEqual(current.stock);
    expect(empty.cart.D005).toBe(0);
    current = demoReduce(current, { type: "sale", payment: "CARD" });
    expect(current.stock.D005).toBe(0);
    expect(current.card).toBe(75600);
    expect(current.cash).toBe(0);
    expect(demoReduce(current, { type: "add", id: "D005" }).cart.D005).toBe(0);
    expect(demoReduce(current, { type: "reset" })).toEqual(initialDemo());
  });
});
