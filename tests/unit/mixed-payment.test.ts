import { describe, expect, it } from "vitest";
import { distributeMixedPayment, normalizeMixedInput } from "../../src/lib/mixed-payment";

describe("smart mixed payment allocation", () => {
  it("balances cash, manual card, manual credit and cash reset", () => {
    expect(distributeMixedPayment("40", "30", "0", "0", "CASH"))
      .toMatchObject({ cash: "30.00", card: "10.00", credit: "0.00" });
    expect(distributeMixedPayment("40", "30", "5", "0", "CARD"))
      .toMatchObject({ cash: "30.00", card: "5.00", credit: "5.00" });
    expect(distributeMixedPayment("40", "30", "5", "3", "CREDIT"))
      .toMatchObject({ cash: "30.00", card: "7.00", credit: "3.00" });
    expect(distributeMixedPayment("40", "30", "5", "3", "CASH"))
      .toMatchObject({ cash: "30.00", card: "10.00", credit: "0.00" });
  });

  it("recalculates totals and clamps overpayments without negative balances", () => {
    expect(distributeMixedPayment("50", "30", "5", "0", "CARD"))
      .toMatchObject({ cash: "30.00", card: "5.00", credit: "15.00" });
    expect(distributeMixedPayment("20", "30", "5", "0", "CARD"))
      .toMatchObject({ cash: "20.00", card: "0.00", credit: "0.00" });
    expect(distributeMixedPayment("40", "30", "100", "0", "CARD"))
      .toMatchObject({ cash: "30.00", card: "10.00", credit: "0.00" });
    expect(distributeMixedPayment("40", "30", "0", "100", "CREDIT"))
      .toMatchObject({ cash: "30.00", card: "0.00", credit: "10.00" });
    expect(normalizeMixedInput("-1", "40")).toBeNull();
    expect(normalizeMixedInput("1.001", "40")).toBeNull();
    expect(normalizeMixedInput("100", "10")).toBe("10.00");
  });

  it("uses exact cents while preserving partial and comma input", () => {
    expect(distributeMixedPayment("12.35", "10,1", "0,2", "0", "CARD"))
      .toMatchObject({ cash: "10.10", card: "0.20", credit: "2.05",
        display: { cash: "10,1", card: "0,2", credit: "2.05" } });
    expect(distributeMixedPayment("40", "3.", "0", "0", "CASH").display.cash).toBe("3.");
    expect(distributeMixedPayment("40", "30", "", "0", "CARD"))
      .toMatchObject({ card: "0.00", credit: "10.00", display: { card: "" } });
  });
});
