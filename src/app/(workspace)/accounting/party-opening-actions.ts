"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { processPartyOpening } from "@/lib/accounting/party-opening";
import { prisma } from "@/lib/prisma";

type State = { error?: string; token?: string; applied?: number;
  rows?: { type: string; id: string; name: string; previous: string; balance: string }[] };

export async function submitPartyOpening(_: State, form: FormData): Promise<State> {
  const { storeId, id: userId } = await requireRole(["OWNER"]);
  await requireCommercialWrite(storeId, "ACCOUNTING");
  const csv = String(form.get("csv") ?? "").trim();
  const text = csv || [form.get("type"), form.get("partyId"), form.get("balance")].join(";");
  const note = String(form.get("note") ?? "");
  const commit = form.get("commit");
  if (commit !== null && (typeof commit !== "string" || !/^[a-f0-9]{64}$/.test(commit))) return { error: "Geçerli önizleme gerekli." };
  try {
    const result = await prisma.$transaction(tx => processPartyOpening(tx, {
      storeId, userId, text, note, correction: form.get("mode") === "correction",
      preview: typeof commit === "string" ? commit : undefined,
    }), { timeout: 60_000 });
    if ("applied" in result) {
      revalidatePath("/accounting");
      revalidatePath("/customers");
      revalidatePath("/suppliers");
    }
    return result;
  } catch (error) {
    if (error instanceof Error && !("code" in error) &&
      /^(Dosya|1–100|\d+\. satır|10–300|Cari |Yetki yok|Etkin cari|Normal hareketi|Önizleme güncel|Açılış karşı hesabı)/.test(error.message)) {
      return { error: error.message };
    }
    return { error: "Açılış işlemi tamamlanamadı. Hiçbir satır kaydedilmedi." };
  }
}
