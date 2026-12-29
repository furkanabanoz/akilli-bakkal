"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { bulkPricePreview, type BulkPricingInput } from "@/lib/bulk-pricing";
import { lockStockValuation } from "@/lib/accounting/stock-lock";

export async function applyBulkPrices(input: BulkPricingInput, fingerprint: string, form: FormData) {
  const actor = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(actor.storeId, "INVENTORY");
  const reason = String(form.get("reason") ?? "").trim();
  if (!reason || reason.length > 300 || form.get("confirm") !== "on") redirect("/products/pricing?error=confirm");
  try {
    await prisma.$transaction(async tx => {
      await lockStockValuation(tx, actor.storeId);
      const current = await bulkPricePreview(tx, actor.storeId, input);
      if (current.fingerprint !== fingerprint) throw new Error("STALE_PRICE_PREVIEW");
      for (const row of current.rows) {
        if (!row.next || row.next === row.previous) continue;
        const updated = await tx.product.updateMany({ where: { id: row.id, storeId: actor.storeId, active: true, salePrice: row.previous }, data: { salePrice: row.next } });
        if (updated.count !== 1) throw new Error("STALE_PRICE_PREVIEW");
        await tx.auditEvent.create({ data: {
          storeId: actor.storeId, actorUserId: actor.id, action: `PRODUCT_PRICE:${row.id}`,
          details: JSON.stringify({ previousPurchase: row.purchasePrice, nextPurchase: row.purchasePrice, previousSale: row.previous,
            nextSale: row.next, averageCost: row.averageCost, reason }),
        } });
      }
    }, { timeout: 30_000 });
  } catch (error) {
    if (error instanceof Error && error.message === "STALE_PRICE_PREVIEW") redirect("/products/pricing?error=stale");
    redirect("/products/pricing?error=save");
  }
  revalidatePath("/products");
  revalidatePath("/sales");
  redirect("/products/pricing?saved=1");
}
