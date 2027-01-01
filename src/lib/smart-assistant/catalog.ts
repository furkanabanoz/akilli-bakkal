import "server-only";

import Decimal from "decimal.js";
import { getInventoryInsights } from "@/lib/inventory-insights-query";
import { prisma } from "@/lib/prisma";
import { getProductsDemand } from "./demand-query";
import { resolveProductDecision } from "./product-decision";
import { estimateReplenishment } from "./eoq";

export async function reviewCatalog(storeId: string, page: number, q: string, supply: {
  leadTimeDays?: number; safetyStock?: string;
}, now: Date) {
  const { batch, demands, packages } = await prisma.$transaction(async tx => {
    const batch = await getInventoryInsights(
      tx, storeId, { page, pageSize: 6, q, ...supply }, now,
    );
    const ids = batch.rows.map(row => row.product.id);
    const demands = await getProductsDemand(storeId, ids, now, tx);
    const packages = ids.length ? await tx.productPackage.findMany({
      where: { storeId, productId: { in: ids }, active: true, baseQuantity: { gt: 0 } },
      select: { id: true, productId: true, name: true, baseQuantity: true, baseUnitSnapshot: true },
      orderBy: [{ baseQuantity: "asc" }, { id: "asc" }],
    }) : [];
    return { batch, demands, packages };
  }, { isolationLevel: "RepeatableRead" });

  const rows = batch.rows.map(row => {
    const demand = demands.get(row.product.id) ?? null;
    const stock = row.product.inventory?.quantity;
    const available = stock ? new Decimal(stock.toString()) : null;
    const resolved = resolveProductDecision(row, demand, supply);
    const quantity = resolved.purchaseQuantity === null ? null : new Decimal(resolved.purchaseQuantity);
    const packageOptions = quantity?.gt(0) ? packages.filter(pack =>
      pack.productId === row.product.id && pack.baseUnitSnapshot === row.product.unit
    ).map(pack => {
      const base = new Decimal(pack.baseQuantity.toString());
      const count = quantity.div(base).ceil();
      const rounded = count.mul(base);
      return { id: pack.id, name: pack.name, count: count.toFixed(), quantity: rounded.toFixed(), extra: rounded.minus(quantity) };
    }).sort((a, b) => a.extra.cmp(b.extra)).slice(0, 3) : [];
    const shared = resolved.decision;
    const consistentStock = resolved.consistent &&
      demand?.integrity !== "INVALID";
    const replenishment = consistentStock && resolved.source.source === "STOCK_ADJUSTED" && demand?.forecast
      ? estimateReplenishment({
          dailyDemand: demand.forecast.daily,
          dailyStandardDeviation: demand.forecast.dailyStandardDeviation,
          unitCost: row.product.inventory?.averageCost?.toString() ?? null,
          leadTimeDays: supply.leadTimeDays,
          piece: row.product.unit === "PIECE",
        })
      : null;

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
      decision = "Kayıtlı tarihli açık sipariş toplamı hedefi karşılıyor; teslimat öncesi stok ve tarihi doğrulayın";
    } else if (cover?.gt(60)) {
      decision = "Almayın · mevcut hızla 60 günden fazla stok; kampanyayı değerlendirin";
    } else if (position && target) {
      decision = "Alımı erteleyin · stok pozisyonu hedefi karşılıyor";
    } else if (cover) {
      decision = "Sipariş kararı için tedarik süresi ve güvenlik stoğu girin";
    }
    if (resolved.source.source === "RECORDED_SALES") {
      decision += " · Düşük güven: kayıtlı satış ortalaması";
    } else if (demand?.forecast?.evidence.quality === "LOW") {
      decision += " · Düşük tahmin güveni: sipariş miktarı önerilmez";
    } else if (resolved.source.source === "STOCK_ADJUSTED") {
      decision += " · Stok geçmişine dayalı tahmin";
    }

    return {
      ...row, demand, cover, decision, critical, replenishment, packageOptions,
      demandSource: resolved.source,
      purchaseQuantity: resolved.purchaseQuantity,
    };
  });
  return { ...batch, rows };
}
