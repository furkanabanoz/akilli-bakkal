import { describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import {
  loadStatementItems, statementDetailMode, statementItemText, STATEMENT_ITEM_LIMIT,
} from "@/app/(workspace)/customers/[id]/statement-detail";

const item = {
  id: "line", productName: "Tarihsel süt", quantity: new Decimal(2), unit: "PIECE",
  unitPrice: new Decimal(8), lineTotal: new Decimal(14), discountAmount: new Decimal(2),
};

describe("customer statement detail", () => {
  it("supports three explicit detail levels without changing accounting totals", () => {
    expect(statementDetailMode(null)).toBe("summary");
    expect(statementDetailMode("unknown")).toBeNull();
    expect(statementItemText(item, "summary")).toBe("");
    expect(statementItemText(item, "products")).toBe("Tarihsel süt · 2 adet");
    expect(statementItemText(item, "full")).toBe("Tarihsel süt · 2 adet × 8,00 TL · İndirim 2,00 TL · Toplam 14,00 TL");
  });

  it("loads only originating sale and return items, never repeats a sale on payment or offset", async () => {
    const sales = vi.fn().mockResolvedValue([{ ...item, saleId: "sale" }]);
    const returns = vi.fn().mockResolvedValue([{ id: "returned", returnId: "return", quantity: new Decimal(1),
      productName: item.productName, lineTotal: new Decimal(7), saleItem: { unit: "PIECE", unitPrice: new Decimal(8) } }]);
    const db = { saleItem: { findMany: sales }, saleReturnItem: { findMany: returns } } as unknown as Parameters<typeof loadStatementItems>[0];
    const scope = { storeId: "store", customerId: "customer" };
    const sale = { type: "CREDIT_SALE", saleId: "sale", saleReturnId: null } as const;
    const returned = { type: "SALE_RETURN", saleId: "sale", saleReturnId: "return" } as const;
    const payment = { type: "PAYMENT", saleId: "sale", saleReturnId: null } as const;
    const offset = { ...payment, type: "OFFSET" } as const;
    const itemsFor = await loadStatementItems(db, scope, [sale, returned, payment, offset]);
    expect(sales).toHaveBeenCalledWith(expect.objectContaining({ where: { saleId: { in: ["sale"] }, sale: scope } }));
    expect(returns).toHaveBeenCalledWith(expect.objectContaining({ where: {
      returnId: { in: ["return"] }, saleReturn: { storeId: "store", sale: scope }, saleItem: { sale: scope },
    } }));
    expect(itemsFor?.(sale)).toHaveLength(1);
    expect(itemsFor?.(returned)[0]?.lineTotal.toString()).toBe("7");
    expect(itemsFor?.(payment)).toEqual([]);
    expect(itemsFor?.(offset)).toEqual([]);
  });

  it("fails closed when the detail count exceeds the supported export limit", async () => {
    const db = { saleItem: { findMany: vi.fn().mockResolvedValue(Array(STATEMENT_ITEM_LIMIT + 1).fill(item)) },
      saleReturnItem: { findMany: vi.fn() } } as unknown as Parameters<typeof loadStatementItems>[0];
    expect(await loadStatementItems(db, { storeId: "store", customerId: "customer" }, [
      { type: "CREDIT_SALE", saleId: "sale", saleReturnId: null },
    ])).toBeNull();
  });
});
