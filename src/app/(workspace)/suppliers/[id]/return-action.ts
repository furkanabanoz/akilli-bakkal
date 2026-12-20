"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { returnToSupplier } from "@/lib/supplier-return";

export async function submitSupplierReturn(supplierId: string, itemId: string, form: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
  const path = "/suppliers/" + encodeURIComponent(supplierId);
  if (form.get("confirm") !== "yes") redirect(path + "?returned=invalid");
  try {
    await returnToSupplier(user, { supplierId, itemId, reference: String(form.get("reference") ?? ""),
      quantity: String(form.get("quantity") ?? "") });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "RETURN_DUPLICATE") redirect(path + "?returned=duplicate");
    if (code === "INVALID_STOCK_SALE") redirect(path + "?returned=stock");
    if (code === "REVERSE_POSITION_OFFSET_FIRST") redirect(path + "?returned=positionOffset");
    if (code.startsWith("RETURN_") || code.startsWith("STOCK_") || code.startsWith("JOURNAL_") ||
      code === "ACCOUNTING_TRANSITION_IN_PROGRESS") redirect(path + "?returned=invalid");
    throw error;
  }
  for (const route of [path, "/suppliers", "/products", "/products/analysis", "/accounting", "/reports", "/"])
    revalidatePath(route);
  redirect(path + "?returned=ok");
}
