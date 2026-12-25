import "server-only";

import Decimal from "decimal.js";
import { getInventoryInsights } from "@/lib/inventory-insights-query";
import { prisma } from "@/lib/prisma";
import { getProductsDemand } from "./demand-query";
import { resolveProductDecision } from "./product-decision";

export async function reviewCatalog(storeId: string, page: number, q: string, supply: {
  leadTimeDays?: number; safetyStock?: string;
}, now: Date) {
  const { batch, demands } = await prisma.$transaction(async tx => {
    const batch = await getInventoryInsights(
      tx, storeId, { page, pageSize: 6, q, ...supply }, now,
    );
    const demands = await getProductsDemand(
      storeId, batch.rows.map(row => row.product.id), now, tx,
    );
    return { batch, demands };
  }, { isolationLevel: "RepeatableRead" });

  const rows = batch.rows.map(row => {
    const demand = demands.get(row.product.id) ?? null;
    const stock = row.product.inventory?.quantity;
    const available = stock ? new Decimal(stock.toString()) : null;
    const resolved = resolveProductDecision(row, demand, supply);
    const shared = resolved.decision;
    const consistentStock = resolved.consistent &&
      demand?.integrity !== "INVALID";

    const cover = shared?.coverDays != null
      ? new Decimal(shared.coverDays) : null;
    const position = shared ? new Decimal(shared.stockPosition) : null;
    const target = shared?.targetStock != null
      ? new Decimal(shared.targetStock) : null;
    const critical = shared?.critical ?? false;
    let decision = "Tahmin için yeterli doğrulanmış veri yok";
    if (!resolved.purchaseQuantity && consistentStock && available?.gt(0) && demand && demand.covered >= 60 && !row.sales.invalid && new Decimal(row.sales.sold90).eq(0)) {
      decision = "Almayın · 60+ stoklu gün, 90 günlük kayıtta net satış yok; ölü stok adayı";
    } else if (position && target && position.lt(target)) {
      decision = critical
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
    if (resolved.source.source === "RECORDED_SALES") {
      decision += " · Düşük güven: kayıtlı satış ortalaması";
    } else if (resolved.source.source === "STOCK_ADJUSTED") {
      decision += " · Stok geçmişine dayalı tahmin";
    }

    return {
      ...row, demand, cover, decision, critical,
      demandSource: resolved.source,
      purchaseQuantity: resolved.purchaseQuantity,
    };
  });
  return { ...batch, rows };
}
