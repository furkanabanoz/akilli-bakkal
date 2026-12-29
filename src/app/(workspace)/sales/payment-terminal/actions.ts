"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { parseCardTerminalConfiguration } from "@/lib/card-terminal";
import { writeCardTerminalConfiguration } from "@/lib/card-terminal-store";

const page = "/sales/payment-terminal";

export async function saveCardTerminal(form: FormData) {
  const actor = await requireWorkspaceRole(["OWNER", "MANAGER"], page);
  const input = parseCardTerminalConfiguration(form);
  if (!input) redirect(page + "?error=validation");

  await writeCardTerminalConfiguration(actor.storeId, actor.id, input);
  revalidatePath(page);
  revalidatePath("/sales");
  redirect(page + "?saved=1");
}
