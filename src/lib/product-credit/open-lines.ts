import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type OpenLine = {
  id: string;
  productName: string;
  unit: string;
  quantity: Prisma.Decimal;
  createdAt: Date;
};

/** Historical candidates only, not a payable product ledger.
 * Any reduction, mixed payment, opening balance or inconsistent account
 * requires explicit reconciliation before historical quantities can be used. */
export async function discoverUntouchedCreditLines(storeId: string, customerId: string) {
  return prisma.$transaction(async tx => {
    const customer = await tx.customer.findFirst({
      where: { id: customerId, storeId },
      select: { balance: true },
    });
    if (!customer || !customer.balance.gt(0)) return { status: "unavailable" as const, lines: [] };
    const entries = await tx.customerLedgerEntry.findMany({
      where: { storeId, customerId },
      select: { type: true, saleId: true, amount: true },
      take: 10001,
    });
    if (!entries.length || entries.length > 10000 ||
        entries.some(e => e.type !== "CREDIT_SALE" || !e.saleId || !e.amount.gt(0)) ||
        new Set(entries.map(e => e.saleId)).size !== entries.length ||
        !entries.reduce((sum, e) => sum.plus(e.amount), new Prisma.Decimal(0)).eq(customer.balance)) {
      return { status: "reconciliation-required" as const, lines: [] };
    }
    const sales = await tx.sale.findMany({
      where: { storeId, customerId, id: { in: entries.map(e => e.saleId!) }, paymentMethod: "CREDIT", status: "COMPLETED" },
      select: { id: true, total: true, createdAt: true, _count: { select: { returns: true } } },
    });
    const amounts = new Map(entries.map(e => [e.saleId, e.amount]));
    if (sales.length !== entries.length || sales.some(s => s._count.returns || !s.total.eq(amounts.get(s.id)!))) {
      return { status: "reconciliation-required" as const, lines: [] };
    }
    const lines = await tx.$queryRaw<OpenLine[]>`
      SELECT i.id, i."productName", i.unit::text AS unit, i.quantity, s."createdAt"
      FROM "SaleItem" i JOIN "Sale" s ON s.id=i."saleId"
      JOIN "Product" p ON p.id=i."productId" AND p."storeId"=s."storeId"
      WHERE s."storeId"=${storeId} AND s."customerId"=${customerId}
      AND s.id IN (${Prisma.join(sales.map(s => s.id))})
      ORDER BY s."createdAt", i.id LIMIT 10001
    `;
    if (!lines.length || lines.length > 10000 || lines.some(l => !l.quantity.gt(0))) {
      return { status: "reconciliation-required" as const, lines: [] };
    }
    return { status: "historical-candidates" as const, lines };
  }, { isolationLevel: "RepeatableRead" });
}
