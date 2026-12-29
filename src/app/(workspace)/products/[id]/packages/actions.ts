"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { createProductPackage, setProductPackageActive } from "@/lib/product-packages";

const text = (form: FormData, key: string) => String(form.get(key) || "").trim();
export async function changePackageAction(productId: string, form: FormData) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(user.storeId, "INVENTORY");
  let failure: string | null = null;
  try {
    const actor = { storeId: user.storeId, userId: user.id };
    if (text(form, "action") === "create") await createProductPackage(prisma, actor, { productId, name: text(form, "name"), factor: text(form, "factor"), barcode: text(form, "barcode") });
    else if (text(form, "action") === "enable" || text(form, "action") === "archive") await setProductPackageActive(prisma, actor, { productId, id: text(form, "packageId"), active: text(form, "action") === "enable" });
    else throw new Error("PACKAGE_INVALID_INPUT");
  } catch (error) { failure = error instanceof Error && /^PACKAGE_[A-Z_]+$/.test(error.message) ? error.message : "PACKAGE_SAVE_FAILED"; }
  revalidatePath(`/products/${productId}/packages`); revalidatePath("/sales");
  redirect(`/products/${encodeURIComponent(productId)}/packages${failure ? `?error=${failure}` : "?saved=1"}`);
}
