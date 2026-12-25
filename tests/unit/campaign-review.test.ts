import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  "src/lib/smart-assistant/campaign-review.ts",
  "utf8",
);

describe("Campaign accounting SQL contract", () => {
  it("retains original sales even after cancellation", () => {
    expect(source).not.toContain("s.status<>'VOIDED'");
  });

  it("includes refund and cancellation events", () => {
    expect(source).toContain('FROM "SaleReturn" r');
    expect(source).not.toContain("r.type=");
    expect(source).toContain('-ri."lineTotal"*100/(100+i."vatRate")');
  });

  it("uses half-open sale periods", () => {
    expect(source).toContain('s."createdAt">=');
    expect(source).toContain('s."createdAt"<${campaign.endsAt}');
    expect(source).not.toContain('s."createdAt"<=');
  });

  it("uses half-open refund periods", () => {
    expect(source).toContain('r."createdAt">=');
    expect(source).toContain('r."createdAt"<${campaign.endsAt}');
    expect(source).not.toContain('r."createdAt"<=');
  });

  it("uses the refund event date rather than original sale date", () => {
    expect(source).toContain('SELECT r."createdAt"');
  });

  it("enforces original sale store isolation", () => {
    expect(source).toContain('original."storeId"=r."storeId"');
    expect(source).toContain('original.id=r."saleId"');
  });

  it("preserves VAT-exclusive revenue", () => {
    expect(source).toContain('i."lineTotal"*100/(100+i."vatRate")');
  });

  it("does not fabricate missing profitability", () => {
    expect(source).toContain("BOOL_AND(cost IS NOT NULL)");
  });
});
