import type { CustomerLedgerType, Prisma } from "@/generated/prisma/client";
import { formatQty } from "@/lib/product-labels";

export type StatementDetailMode = "summary" | "products" | "full";

type StatementLink = {
  type: CustomerLedgerType;
  saleId: string | null;
  saleReturnId: string | null;
};

export type StatementItem = {
  id: string;
  productName: string;
  quantity: Prisma.Decimal;
  unit: string;
  unitPrice: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  discountAmount?: Prisma.Decimal;
};

export const STATEMENT_ITEM_LIMIT = 20_000;

export function statementDetailMode(value: string | null): StatementDetailMode | null {
  if (value === null || value === "summary") return "summary";
  return value === "products" || value === "full" ? value : null;
}

export function statementItemText(item: StatementItem, mode: StatementDetailMode) {
  if (mode === "summary") return "";
  const quantity = formatQty(item.quantity, item.unit);
  if (mode === "products") return `${item.productName} · ${quantity}`;
  const money = (value: Prisma.Decimal) => `${value.toFixed(2).replace(".", ",")} TL`;
  return `${item.productName} · ${quantity} × ${money(item.unitPrice)}${item.discountAmount?.gt(0) ? ` · İndirim ${money(item.discountAmount)}` : ""} · Toplam ${money(item.lineTotal)}`;
}

function groupItems<T extends StatementItem>(rows: T[], key: (row: T) => string) {
  const groups = new Map<string, StatementItem[]>();
  for (const row of rows) {
    const id = key(row);
    const group = groups.get(id) ?? [];
    group.push(row);
    groups.set(id, group);
  }
  return groups;
}

/**
 * Historical document snapshots only. No present-day product prices and no
 * matching by date/name or inference about the remaining quantity of a debt.
 * Payment or offset entries may link a sale; they must never repeat its goods.
 */
export async function loadStatementItems(
  db: Pick<Prisma.TransactionClient, "saleItem" | "saleReturnItem">,
  scope: { storeId: string; customerId: string },
  entries: StatementLink[],
) {
  const saleIds = [...new Set(entries.flatMap(e => e.type === "CREDIT_SALE" && e.saleId ? [e.saleId] : []))];
  const returnIds = [...new Set(entries.flatMap(e => e.type === "SALE_RETURN" && e.saleReturnId ? [e.saleReturnId] : []))];
  const [sales, returns] = await Promise.all([
    saleIds.length ? db.saleItem.findMany({
      where: { saleId: { in: saleIds }, sale: scope },
      select: { id: true, saleId: true, productName: true, quantity: true, unit: true, unitPrice: true, lineTotal: true, discountAmount: true },
      orderBy: { id: "asc" },
      take: STATEMENT_ITEM_LIMIT + 1,
    }) : [],
    returnIds.length ? db.saleReturnItem.findMany({
      where: { returnId: { in: returnIds }, saleReturn: { storeId: scope.storeId, sale: scope }, saleItem: { sale: scope } },
      select: { id: true, returnId: true, productName: true, quantity: true, lineTotal: true,
        saleItem: { select: { unit: true, unitPrice: true } } },
      orderBy: { id: "asc" },
      take: STATEMENT_ITEM_LIMIT + 1,
    }) : [],
  ]);
  if (sales.length + returns.length > STATEMENT_ITEM_LIMIT) return null;
  const bySale = groupItems(sales, item => item.saleId);
  const byReturn = groupItems(returns.map(item => ({ ...item, ...item.saleItem })), item => item.returnId);
  return (entry: StatementLink): StatementItem[] => {
    if (entry.type === "CREDIT_SALE" && entry.saleId) return bySale.get(entry.saleId) ?? [];
    if (entry.type === "SALE_RETURN" && entry.saleReturnId) return byReturn.get(entry.saleReturnId) ?? [];
    return [];
  };
}
