import { describe, expect, it } from "vitest";
import { statementEntryLabel, statementRange, statementCsvText } from "../../src/lib/statement-export";
describe("customer statement presentation", () => {
  it("labels movements and reversals in Turkish", () => {
    expect(statementEntryLabel("CREDIT_SALE")).toBe("Veresiye satış");
    expect(statementEntryLabel("PAYMENT", true)).toBe("Tahsilat tersleme");
    expect(statementEntryLabel("SALE_RETURN")).toBe("Satış iadesi");
  });
  it("uses Istanbul day boundaries and rejects invalid ranges", () => {
    expect(statementRange(new URLSearchParams("from=2026-12-01&to=2026-12-01"))?.start.toISOString()).toBe("2026-11-30T21:00:00.000Z");
    expect(statementRange(new URLSearchParams("from=2026-02-31&to=2026-03-01"))).toBeNull();
    expect(statementRange(new URLSearchParams("from=2026-12-02&to=2026-12-01"))).toBeNull();
  });
  it("escapes spreadsheet formula injection", () => {
    expect(statementCsvText("=1+1")).toBe("\"'=1+1\"");
  });
});
