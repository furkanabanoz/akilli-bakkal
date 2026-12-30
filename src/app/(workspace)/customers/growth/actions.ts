"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { assertCommercialWrite, requireCommercialWrite } from "@/lib/saas/tenant-access";
import { prisma } from "@/lib/prisma";

const path = "/customers/growth";
const CONFLICT = "CUSTOMER_GROUP_CONFLICT";

export async function assignCustomerGroup(form: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], path);
  await requireCommercialWrite(user.storeId, "CUSTOMERS");
  const values = form.getAll("customerId");
  const group = form.get("group");
  if (typeof group !== "string" || !group.trim() || group.trim().length > 80 ||
     values.length < 1 || values.length > 25 ||
     values.some(value => typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/.test(value))) {
    redirect(path + "?error=validation");
  }
  const ids = [...new Set(values as string[])].sort();
  const name = group.trim();
  try {
    await prisma.$transaction(async tx => {
      await assertCommercialWrite(tx, user.storeId, "CUSTOMERS");
      // The update predicate also guards concurrent edits; never overwrite existing groups.
      const result = await tx.customer.updateMany({
        where: { storeId: user.storeId, active: true, id: { in: ids },
          OR: [{ customerGroup: null }, { customerGroup: "" }] },
        data: { customerGroup: name },
      });
      if (result.count !== ids.length) throw new Error(CONFLICT);
      await tx.auditEvent.create({ data: { storeId: user.storeId, actorUserId: user.id,
        action: "CUSTOMER_GROUP_ASSIGNED", details: JSON.stringify({ customerIds: ids, group: name }) } });
    });
  } catch (error) {
    if (error instanceof Error && error.message === CONFLICT) redirect(path + "?error=conflict");
    throw error;
  }
  revalidatePath("/customers");
  for (const id of ids) revalidatePath("/customers/" + id);
  revalidatePath(path);
  redirect(path + "?saved=" + ids.length);
}
