"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { approveStockCount, cancelStockCount, createStockCount, refreshStockCountLine, saveStockCountLine } from "@/lib/stock-counts";
import { StockError } from "@/lib/stock";

const text = (form: FormData, key: string) => String(form.get(key) || "").trim();
const errorCode = (error: unknown) => error instanceof StockError ? error.code : error instanceof Error && /^COUNT_[A-Z_]+$/.test(error.message) ? error.message : "COUNT_SAVE_FAILED";

export async function createCountAction(form: FormData) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(user.storeId, "INVENTORY");
  let id: string;
  try { id = (await createStockCount(prisma, { storeId: user.storeId, userId: user.id }, { title: text(form, "title"), categoryId: text(form, "categoryId") || undefined })).id; }
  catch (error) { redirect(`/products/counts?error=${errorCode(error)}`); }
  redirect(`/products/counts/${id}`);
}

export async function changeCountAction(id: string, form: FormData) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(user.storeId, "INVENTORY");
  const actor = { storeId: user.storeId, userId: user.id };
  const input = { id, version: Number(text(form, "version")) };
  let failure: string | undefined;
  try {
    const action = text(form, "action");
    if (action === "save") await saveStockCountLine(prisma, actor, { ...input, lineId: text(form, "lineId"), countedQuantity: text(form, "countedQuantity"), confirmedUnitCost: text(form, "confirmedUnitCost") });
    else if (action === "recount") await refreshStockCountLine(prisma, actor, { ...input, lineId: text(form, "lineId") });
    else if (action === "approve" && text(form, "confirmed") === "yes") await approveStockCount(prisma, actor, input);
    else if (action === "cancel" && text(form, "confirmed") === "yes") await cancelStockCount(prisma, actor, input);
    else throw new Error("COUNT_CONFIRM_REQUIRED");
  } catch (error) { failure = errorCode(error); }
  revalidatePath(`/products/counts/${id}`);
  revalidatePath("/products");
  const params = new URLSearchParams();
  if (failure) params.set("error", failure);
  if (text(form, "q")) params.set("q", text(form, "q"));
  redirect(`/products/counts/${encodeURIComponent(id)}?${params}`);
}
