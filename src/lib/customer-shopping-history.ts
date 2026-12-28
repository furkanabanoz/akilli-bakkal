import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export const HISTORY_PAGE_SIZE = 20;
export function historyPage(value?: string) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? Math.min(n, 100000) : 1;
}
export function netShoppingTotal(gross: Prisma.Decimal | null, refunds: Prisma.Decimal | null) {
  return (gross ?? new Prisma.Decimal(0)).minus(refunds ?? 0);
}
export function historyDate(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(value + "T00:00:00+03:00");
  if (!Number.isFinite(date.getTime()) || new Date(date.getTime()+10800000).toISOString().slice(0,10) !== value) return undefined;
  return date;
}
export async function customerShoppingHistory(storeId: string, customerId: string, filters: { from?: string; to?: string; historyPayment?: string; page?: string; tab?: string }) {
  return prisma.$transaction(async tx => {
    const from = historyDate(filters.from);
    const to = historyDate(filters.to);
    const date = { ...(from ? { gte: from } : {}), ...(to ? { lt: new Date(to.getTime()+86400000) } : {}) };
    const payment = filters.historyPayment;
    const where: Prisma.SaleWhereInput = { storeId, customerId, createdAt: date,
      ...(payment === "CASH" || payment === "CARD" || payment === "CREDIT" || payment === "MIXED" ? { paymentMethod: payment } : {}) };
    const valid: Prisma.SaleWhereInput = { AND: [where, { status: { not: "VOIDED" } }] };
    const returnsWhere: Prisma.SaleReturnWhereInput = { storeId, sale: { is: where } };
    const ledgerWhere: Prisma.CustomerLedgerEntryWhereInput = { storeId, customerId, type: "PAYMENT", createdAt: date };
    const tab = filters.tab === "payments" || filters.tab === "returns" || filters.tab === "products" ? filters.tab : "sales";
    const productWhere: Prisma.SaleItemWhereInput = { sale: { is: valid }, product: { storeId } };
    const productScope = Prisma.sql`FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
      JOIN "Product" p ON p.id = i."productId"
      WHERE s."storeId" = ${storeId} AND p."storeId" = ${storeId}
      AND s."customerId" = ${customerId} AND s.status <> 'VOIDED'
      ${from ? Prisma.sql`AND s."createdAt" >= ${from}` : Prisma.empty}
      ${to ? Prisma.sql`AND s."createdAt" < ${new Date(to.getTime()+86400000)}` : Prisma.empty}
      ${payment === "CASH" || payment === "CARD" || payment === "CREDIT" || payment === "MIXED" ? Prisma.sql`AND s."paymentMethod"::text = ${payment}` : Prisma.empty}`;
    const [gross, refunds, saleCount, returnCount, paymentCount, productCount] = await Promise.all([
      tx.sale.aggregate({ where: valid, _sum: { total: true }, _count: true, _max: { createdAt: true } }),
      tx.saleReturn.aggregate({ where: { storeId, type: "RETURN", sale: { is: valid } }, _sum: { total: true } }),
      tx.sale.count({ where }),
      tx.saleReturn.count({ where: returnsWhere }),
      tx.customerLedgerEntry.count({ where: ledgerWhere }),
      tab === "products" ? tx.$queryRaw<{ count: bigint }[]>(Prisma.sql`SELECT count(*) AS count FROM (SELECT i."productId", i."productName", i.unit ${productScope} GROUP BY 1,2,3) grouped`) : Promise.resolve([]),
    ]);
    const count = tab === "sales" ? saleCount : tab === "returns" ? returnCount : tab === "payments" ? paymentCount : Number(productCount[0]?.count ?? 0);
    const pages = Math.max(1, Math.ceil(count/HISTORY_PAGE_SIZE));
    const page = Math.min(historyPage(filters.page), pages);
    const paging = { skip: (page-1)*HISTORY_PAGE_SIZE, take: HISTORY_PAGE_SIZE };
    const [sales, returns, payments] = await Promise.all([
      tab === "sales" ? tx.sale.findMany({ where, ...paging, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id:true, createdAt:true, total:true, status:true, paymentMethod:true, payments:{where:{storeId},select:{method:true,amount:true}}, items:{select:{id:true,productName:true,quantity:true,unit:true,unitPrice:true,lineTotal:true}}, returns:{where:{storeId},select:{total:true,type:true}} } }) : Promise.resolve([]),
      tab === "returns" ? tx.saleReturn.findMany({ where: returnsWhere, ...paging, orderBy:[{createdAt:"desc"},{id:"desc"}], select:{id:true,saleId:true,createdAt:true,total:true,type:true,method:true,items:{select:{id:true,productName:true,quantity:true,lineTotal:true}}} }) : Promise.resolve([]),
      tab === "payments" ? tx.customerLedgerEntry.findMany({ where:ledgerWhere,...paging,orderBy:[{createdAt:"desc"},{id:"desc"}],select:{id:true,createdAt:true,amount:true,method:true,balanceAfter:true,note:true,productCreditReversalOfId:true} }) : Promise.resolve([]),
    ]);
    const visibleProducts = tab === "products" ? await tx.saleItem.groupBy({
      by: ["productId", "productName", "unit"], where: productWhere,
      _sum: { quantity: true, lineTotal: true },
      orderBy: [{ productName: "asc" }, { productId: "asc" }, { unit: "asc" }],
      ...paging,
    }) : [];
    const returned = visibleProducts.length ? await tx.$queryRaw<{
      productId: string; productName: string; unit: string;
      quantity: Prisma.Decimal; lineTotal: Prisma.Decimal;
    }[]>(Prisma.sql`
      SELECT i."productId", i."productName", i.unit::text AS unit,
        SUM(ri.quantity) AS quantity, SUM(ri."lineTotal") AS "lineTotal"
      FROM "SaleReturnItem" ri
      JOIN "SaleReturn" r ON r.id = ri."returnId"
      JOIN "SaleItem" i ON i.id = ri."saleItemId"
      JOIN "Sale" s ON s.id = i."saleId" AND s.id = r."saleId"
      JOIN "Product" p ON p.id = i."productId"
      WHERE r."storeId" = ${storeId} AND r.type = 'RETURN'
        AND s."storeId" = ${storeId} AND s."customerId" = ${customerId}
        AND p."storeId" = ${storeId} AND s.status <> 'VOIDED'
        ${from ? Prisma.sql`AND s."createdAt" >= ${from}` : Prisma.empty}
        ${to ? Prisma.sql`AND s."createdAt" < ${new Date(to.getTime()+86400000)}` : Prisma.empty}
        ${payment === "CASH" || payment === "CARD" || payment === "CREDIT" || payment === "MIXED" ? Prisma.sql`AND s."paymentMethod"::text = ${payment}` : Prisma.empty}
        AND (${Prisma.join(visibleProducts.map(p => Prisma.sql`(i."productId" = ${p.productId} AND i."productName" = ${p.productName} AND i.unit::text = ${p.unit})`), " OR ")})
      GROUP BY 1,2,3
    `) : [];
    const returnedByProduct = new Map(returned.map(r => [JSON.stringify([r.productId,r.productName,r.unit]), r]));
    const products = visibleProducts.map(product => {
      const refunded = returnedByProduct.get(JSON.stringify([product.productId,product.productName,product.unit]));
      return {
        ...product,
        returnedQuantity: refunded?.quantity ?? new Prisma.Decimal(0),
        returnedAmount: refunded?.lineTotal ?? new Prisma.Decimal(0),
        netQuantity: netShoppingTotal(product._sum.quantity, refunded?.quantity ?? null),
        netAmount: netShoppingTotal(product._sum.lineTotal, refunded?.lineTotal ?? null),
      };
    });
    return { tab, page, pages, count, sales, returns, payments, products, gross:gross._sum.total, net:netShoppingTotal(gross._sum.total,refunds._sum.total), refunds:refunds._sum.total, visits:gross._count, last:gross._max.createdAt };
  }, { isolationLevel: "RepeatableRead" });
}
