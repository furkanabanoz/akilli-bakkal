import { afterEach, describe, expect, it, vi } from "vitest";
import { markCheckoutPhase } from "../../src/lib/pos-checkout-timing";

afterEach(() => { vi.unstubAllGlobals(); });

describe("checkout timing diagnostics", () => {
  it("replaces previous phase marks on a new attempt without clearing unrelated marks", () => {
    performance.mark("pos-test-unrelated");
    try {
      markCheckoutPhase("start");
      markCheckoutPhase("staged");
      markCheckoutPhase("finished");
      markCheckoutPhase("start");
      expect(performance.getEntriesByName("pos-checkout:start")).toHaveLength(1);
      expect(performance.getEntriesByName("pos-checkout:staged")).toHaveLength(0);
      expect(performance.getEntriesByName("pos-checkout:finished")).toHaveLength(0);
      expect(performance.getEntriesByName("pos-test-unrelated")).toHaveLength(1);
    } finally { performance.clearMarks("pos-test-unrelated"); performance.clearMarks("pos-checkout:start"); }
  });
  it("cannot throw or stop checkout if User Timing is unavailable", () => {
    vi.stubGlobal("performance", { mark: () => { throw new Error("unavailable"); }, clearMarks: () => { throw new Error("unavailable"); } });
    expect(() => markCheckoutPhase("start")).not.toThrow();
    expect(() => markCheckoutPhase("finished")).not.toThrow();
  });
});
