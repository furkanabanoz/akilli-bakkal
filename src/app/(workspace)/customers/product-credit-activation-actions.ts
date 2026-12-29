"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { requireActiveAccounting } from "@/lib/accounting/status";
import { activateProductCredit, isProductCreditActivationEnabled } from "@/lib/product-credit/activation";
import { prisma } from "@/lib/prisma";

export async function enableCustomerProductCredit(form: FormData) {
  const user = await requireWorkspaceRole(["OWNER"], "/customers");
  await requireCommercialWrite(user.storeId, "CUSTOMERS");
  const read = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const id = read("customerId");
  if (!id || id.length > 128) redirect("/customers");
  const path = "/customers/" + encodeURIComponent(id);
  if (!isProductCreditActivationEnabled()) redirect(path + "?error=productCreditActivationDisabled");
  const reference = read("agreementReference");
  if (!reference || reference.length > 128 || form.get("agreementConfirmed") !== "on") {
    redirect(path + "?error=productCreditActivationAgreement");
  }
  try {
    await prisma.$transaction(async tx => {
      await requireActiveAccounting(tx, user.storeId);
      await activateProductCredit(tx, {
        storeId: user.storeId, customerId: id, actorUserId: user.id,
      }, reference);
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const key = code === "EXISTING_MONETARY_BALANCE" || code === "OPEN_PRODUCT_CREDIT" ? "productCreditActivationBalance"
      : code === "ACCOUNTING_NOT_ACTIVE" ? "productCreditActivationAccounting"
      : "productCreditActivation";
    redirect(path + "?error=" + key);
  }
  revalidatePath("/customers");
  revalidatePath(path);
  revalidatePath("/sales");
  redirect(path + "?productCreditActivated=1");
}
