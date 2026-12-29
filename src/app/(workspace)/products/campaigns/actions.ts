"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";

const field = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

export async function createCampaign(form: FormData) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(user.storeId, "INVENTORY");
  const campaignId = field(form, "campaignId");
  const name = field(form, "name");
  const productId = field(form, "productId");
  const categoryId = field(form, "categoryId");
  const kind = field(form, "kind");
  const value = field(form, "value").replace(",", ".");
  const minimum = field(form, "minimum").replace(",", ".");
  const maximum = field(form, "maximum").replace(",", ".");
  const priority = Number(field(form, "priority") || "0");
  const start = field(form, "start");
  const end = field(form, "end");
  const date = (input: string) => {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input)) return new Date(NaN);
    const parsed = new Date(`${input}:00+03:00`);
    // Reject normalized dates such as February 30 rather than silently shifting them.
    if (!Number.isFinite(parsed.getTime()) ||
        new Date(parsed.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 16) !== input) return new Date(NaN);
    return parsed;
  };
  const startsAt = date(start), endsAt = date(end);
  if (!name || name.length > 120 || Boolean(productId) === Boolean(categoryId) ||
      !["PERCENT", "FIXED", "BUY_THREE_PAY_TWO", "SECOND_ITEM_PERCENT"].includes(kind) ||
      !/^\d{1,9}(\.\d{1,2})?$/.test(value) || !/^\d{1,9}(\.\d{1,3})?$/.test(minimum) ||
      (maximum && !/^\d{1,9}(\.\d{1,2})?$/.test(maximum)) ||
      !Number.isInteger(priority) || Math.abs(priority) > 10000 ||
      !Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || startsAt >= endsAt ||
      new Prisma.Decimal(minimum).lte(0) || (maximum && new Prisma.Decimal(maximum).lte(0)) ||
      (["PERCENT", "SECOND_ITEM_PERCENT"].includes(kind) && new Prisma.Decimal(value).gt(100))) {
    redirect("/products/campaigns?error=validation");
  }
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${user.storeId} FOR NO KEY UPDATE`;
    const scope = productId
      ? await tx.product.findFirst({ where: { id: productId, storeId: user.storeId, active: true }, select: { id: true } })
      : await tx.category.findFirst({ where: { id: categoryId, storeId: user.storeId }, select: { id: true } });
    if (!scope) redirect("/products/campaigns?error=scope");
    const data = {
      name, productId: productId || null, categoryId: categoryId || null,
      kind, value, minimumQuantity: minimum, maximumDiscount: maximum || null,
      priority, startsAt, endsAt,
    };
    let savedId: string;
    if (campaignId) {
      const result = await tx.campaign.updateMany({ where: { id: campaignId, storeId: user.storeId }, data });
      if (result.count !== 1) redirect("/products/campaigns?error=scope");
      savedId = campaignId;
    } else {
      savedId = (await tx.campaign.create({ data: { ...data, storeId: user.storeId, active: false } })).id;
    }
    await tx.auditEvent.create({ data: { storeId: user.storeId, actorUserId: user.id,
      action: campaignId ? "CAMPAIGN_UPDATED" : "CAMPAIGN_CREATED", details: JSON.stringify({ campaignId: savedId }) } });
  });
  revalidatePath("/products/campaigns");
  redirect("/products/campaigns?saved=1");
}

export async function setCampaignActive(form: FormData) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(user.storeId, "INVENTORY");
  const campaignId = field(form, "campaignId");
  const status = field(form, "active");
  if (!campaignId || !["true", "false"].includes(status)) redirect("/products/campaigns?error=validation");
  const active = status === "true";
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${user.storeId} FOR NO KEY UPDATE`;
    const result = await tx.campaign.updateMany({ where: { id: campaignId, storeId: user.storeId,
      ...(active ? { endsAt: { gt: new Date() } } : {}) }, data: { active } });
    if (!result.count) redirect("/products/campaigns?error=scope");
    await tx.auditEvent.create({ data: { storeId: user.storeId, actorUserId: user.id,
      action: active ? "CAMPAIGN_ENABLED" : "CAMPAIGN_DISABLED", details: JSON.stringify({ campaignId }) } });
  });
  revalidatePath("/products/campaigns");
  redirect("/products/campaigns?saved=1");
}
