"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { reverseCashProductCreditSettlement } from "@/lib/product-credit/reverse-settlement";

export async function reverseCustomerProductCredit(form: FormData) {
  const user = await requireWorkspaceRole(["OWNER"], "/customers");
  const read = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const customerId = read("customerId");
  const settlementId = read("settlementId");
  const key = read("idempotencyKey");
  const reason = read("reason");
  const refundConfirmed = form.get("refundConfirmed") === "on";
  const path = "/customers/" + encodeURIComponent(customerId);
  if (!customerId || customerId.length > 200 || !settlementId || settlementId.length > 200 ||
      reason.length < 3 || reason.length > 200 || !refundConfirmed ||
      !/^[a-f0-9]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
    redirect(customerId ? path + "?error=productCreditReversal" : "/customers");
  }
  const requestFingerprint = createHash("sha256").update(JSON.stringify([
    "PRODUCT_CREDIT_REVERSAL", customerId, settlementId, user.id, reason, refundConfirmed,
  ])).digest("hex");
  try {
    await prisma.$transaction(tx => reverseCashProductCreditSettlement(tx, {
      storeId: user.storeId, customerId, actorUserId: user.id, settlementId,
      idempotencyKey: key, requestFingerprint, reason, refundConfirmed,
    }));
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const errorKey = code === "PRODUCT_CREDIT_REVERSAL_ALREADY_POSTED" ? "productCreditAlreadyReversed"
      : code === "PRODUCT_CREDIT_REVERSAL_UNSUPPORTED" ? "productCreditReversalUnsupported"
      : code === "CASH_SESSION_REQUIRED" || code === "PRODUCT_CREDIT_REVERSAL_CASH_INSUFFICIENT" ? "productCreditReversalCash"
      : code === "PRODUCT_CREDIT_REVERSAL_PERIOD_CLOSED" || code === "ACCOUNTING_PERIOD_CLOSED" ? "productCreditReversalPeriod"
      : "productCreditReversal";
    redirect(path + "?error=" + errorKey);
  }
  revalidatePath("/customers");
  revalidatePath(path);
  revalidatePath("/cash");
  revalidatePath("/accounting");
  redirect(path + "?reversed=1");
}
