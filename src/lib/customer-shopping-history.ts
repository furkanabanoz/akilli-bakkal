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
    const [gross, refunds, saleCount, returnCount, paymentCount, productGroups] = await Promise.all([
      tx.sale.aggregate({ where: valid, _sum: { total: true }, _count: true, _max: { createdAt: true } }),
      tx.saleReturn.aggregate({ where: { storeId, type: "RETURN", sale: { is: valid } }, _sum: { total: true } }),
      tx.sale.count({ where }),
      tx.saleReturn.count({ where: returnsWhere }),
      tx.customerLedgerEntry.count({ where: ledgerWhere }),
      tab === "products" ? tx.saleItem.groupBy({ by: ["productId","productName","unit"], where: productWhere, _sum: { quantity: true, lineTotal: true }, orderBy: [{ productName: "asc" }, { productId: "asc" }, { unit: "asc" }] }) : Promise.resolve([]),
    ]);
    const count = tab === "sales" ? saleCount : tab === "returns" ? returnCount : tab === "payments" ? paymentCount : productGroups.length;
    const pages = Math.max(1, Math.ceil(count/HISTORY_PAGE_SIZE));
    const page = Math.min(historyPage(filters.page), pages);
    const paging = { skip: (page-1)*HISTORY_PAGE_SIZE, take: HISTORY_PAGE_SIZE };
    const [sales, returns, payments] = await Promise.all([
      tab === "sales" ? tx.sale.findMany({ where, ...paging, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id:true, createdAt:true, total:true, status:true, paymentMethod:true, payments:{where:{storeId},select:{method:true,amount:true}}, items:{select:{id:true,productName:true,quantity:true,unit:true,unitPrice:true,lineTotal:true}}, returns:{where:{storeId},select:{total:true,type:true}} } }) : Promise.resolve([]),
      tab === "returns" ? tx.saleReturn.findMany({ where: returnsWhere, ...paging, orderBy:[{createdAt:"desc"},{id:"desc"}], select:{id:true,saleId:true,createdAt:true,total:true,type:true,method:true,items:{select:{id:true,productName:true,quantity:true,lineTotal:true}}} }) : Promise.resolve([]),
      tab === "payments" ? tx.customerLedgerEntry.findMany({ where:ledgerWhere,...paging,orderBy:[{createdAt:"desc"},{id:"desc"}],select:{id:true,createdAt:true,amount:true,method:true,balanceAfter:true,note:true,productCreditReversalOfId:true} }) : Promise.resolve([]),
    ]);
    const visibleProducts = productGroups.slice(paging.skip,paging.skip+paging.take);
    const products = await Promise.all(visibleProducts.map(async product => {
      const refunded = await tx.saleReturnItem.aggregate({
        where: {
          saleItem: { is: { ...productWhere, productId: product.productId, productName: product.productName, unit: product.unit } },
          saleReturn: { is: { storeId, type: "RETURN", sale: { is: valid } } },
        },
        _sum: { quantity: true, lineTotal: true },
      });
      return {
        ...product,
        returnedQuantity: refunded._sum.quantity ?? new Prisma.Decimal(0),
        returnedAmount: refunded._sum.lineTotal ?? new Prisma.Decimal(0),
        netQuantity: netShoppingTotal(product._sum.quantity, refunded._sum.quantity),
        netAmount: netShoppingTotal(product._sum.lineTotal, refunded._sum.lineTotal),
      };
    }));
    return { tab, page, pages, count, sales, returns, payments, products, gross:gross._sum.total, net:netShoppingTotal(gross._sum.total,refunds._sum.total), refunds:refunds._sum.total, visits:gross._count, last:gross._max.createdAt };
  }, { isolationLevel: "RepeatableRead" });
}
