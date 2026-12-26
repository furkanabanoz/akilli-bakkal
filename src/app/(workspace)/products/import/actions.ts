"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import {
  runProductImport,
  type ProductImportOptions,
} from "@/lib/product-import";

export async function importProducts(
  rows: string[][],
  expected?: string,
  options?: ProductImportOptions,
) {
  const { storeId, id: actorUserId, authVersion } = await requireRole(["OWNER", "MANAGER"]);

  const result = await runProductImport(
    storeId,
    actorUserId,
    rows,
    expected,
    options,
    authVersion,
  );

  if (result.saved) revalidatePath("/products");

  return result;
}
