import "server-only";

import Decimal from "decimal.js";
import { getInventoryInsights } from "@/lib/inventory-insights-query";
import { prisma } from "@/lib/prisma";
import { getProductDemand } from "./demand-query";

export async function reviewCatalog(storeId: string, page: number, q: string, supply: {
  leadTimeDays?: number; safetyStock?: string;
}, now: Date) {
  const batch = await getInventoryInsights(prisma, storeId, { page, pageSize: 6, q, ...supply }, now);
  const rows = await Promise.all(batch.rows.map(async row => {
    const demand = await getProductDemand(storeId, row.product.id, now);
    const daily = demand?.forecast ? new Decimal(demand.forecast.daily) : null;
    const stock = row.product.inventory?.quantity;
    const available = stock ? new Decimal(stock.toString()) : null;
    const cover = available && daily?.gt(0) ? available.div(daily) : null;
    const position = available?.plus(row.pendingInHorizon);
    const target = daily?.gt(0) && supply.leadTimeDays !== undefined && supply.safetyStock !== undefined
      ? daily.mul(supply.leadTimeDays).plus(supply.safetyStock) : null;
    const required = position && target ? Decimal.max(0, target.minus(position)) : null;
    const proposed = required?.toDecimalPlaces(row.product.unit === "PIECE" ? 0 : 3, Decimal.ROUND_CEIL);
    const critical = cover !== null && supply.leadTimeDays !== undefined && cover.lte(supply.leadTimeDays);
    let decision = "Tahmin için yeterli doğrulanmış veri yok";
    if (available?.gt(0) && demand && demand.covered >= 60 && !row.sales.invalid && new Decimal(row.sales.sold90).eq(0)) {
      decision = "Almayın · 60+ stoklu gün, 90 günlük kayıtta net satış yok; ölü stok adayı";
    } else if (position && target && position.lt(target)) {
      decision = cover && supply.leadTimeDays !== undefined && cover.lte(supply.leadTimeDays)
        ? "Bugün inceleyin · teslimattan önce stok tükenebilir" : "Yakında sipariş ihtiyacını inceleyin";
    } else if (position && target && row.pendingInHorizon !== "0" && available?.lt(target) && position.gte(target)) {
      decision = "Bekleyin · zamanında beklenen açık sipariş hedefi karşılıyor";
    } else if (cover?.gt(60)) {
      decision = "Almayın · mevcut hızla 60 günden fazla stok; kampanyayı değerlendirin";
    } else if (position && target) {
      decision = "Alımı erteleyin · stok pozisyonu hedefi karşılıyor";
    } else if (cover) {
      decision = "Sipariş kararı için tedarik süresi ve güvenlik stoğu girin";
    }
    return { ...row, demand, cover, decision, critical,
      purchaseQuantity: proposed?.gt(0) && proposed.lt("100000000") ? proposed.toString() : null };
  }));
  return { ...batch, rows };
}
