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
      const changes = current.rows.filter(row => row.next && row.next !== row.previous);

      // Store lock + serializable snapshot + per-row compare-and-set protect the
      // complete reviewed scope. Batched set-based writes avoid 20K round trips.
      for (let offset = 0; offset < changes.length; offset += 500) {
        const batch = changes.slice(offset, offset + 500);
        const payload = JSON.stringify(batch.map(({ id, previous, next, updatedAt }) => ({ id, previous, next, updatedAt })));
        const updated = await tx.$executeRaw`
          UPDATE "Product" AS p
          SET "salePrice" = r.next, "updatedAt" = (clock_timestamp() AT TIME ZONE 'UTC')
          FROM jsonb_to_recordset(${payload}::jsonb) AS r(id text, previous numeric, next numeric, "updatedAt" timestamp)
          WHERE p.id = r.id AND p."storeId" = ${actor.storeId} AND p.active
            AND p."salePrice" = r.previous AND p."updatedAt" = r."updatedAt"
        `;
        if (updated !== batch.length) throw new Error("STALE_PRICE_PREVIEW");
        await tx.auditEvent.createMany({ data: batch.map(row => ({
          storeId: actor.storeId, actorUserId: actor.id, action: `PRODUCT_PRICE:${row.id}`,
          details: JSON.stringify({ previousPurchase: row.purchasePrice, nextPurchase: row.purchasePrice, previousSale: row.previous,
            nextSale: row.next, averageCost: row.averageCost, reason, batchId: current.fingerprint }),
        })) });
      }
    }, { timeout: 60_000, isolationLevel: "Serializable" });
  } catch (error) {
    if ((error instanceof Error && error.message === "STALE_PRICE_PREVIEW") ||
      (error && typeof error === "object" && "code" in error && error.code === "P2034")) redirect("/products/pricing?error=stale");
    redirect("/products/pricing?error=save");
  }
  revalidatePath("/products");
  revalidatePath("/products/labels");
  revalidatePath("/sales");
  redirect("/products/pricing?saved=1&batch=" + encodeURIComponent(fingerprint));
}
