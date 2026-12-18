"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { POST as submitSealedSale } from "@/app/api/offline/sealed-sales/route";

export async function reviewOfflineReceipt(form: FormData) {
  const actor = await requireRole(["OWNER", "MANAGER"]);
  const id = form.get("receiptId");
  const decision = form.get("decision");
  const noteValue = form.get("note");
  const note = typeof noteValue === "string" ? noteValue.trim() : "";
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id) ||
    !["RETRY", "REJECT"].includes(String(decision)) || note.length < 5 || note.length > 500) {
    throw new Error("İnceleme için geçerli bir karar ve 5–500 karakter açıklama girin.");
  }
  const receipt = await prisma.$transaction(async (tx) => {
    const record = await tx.offlineReceipt.findFirst({
      where: { id, storeId: actor.storeId, state: "REVIEW" },
    });
    if (!record) return null;
    const updated = await tx.offlineReceipt.updateMany({
      where: { id, storeId: actor.storeId, state: "REVIEW" },
      data: { state: decision === "RETRY" ? "RECEIVED" : "REJECTED",
        reviewedAt: new Date(), reviewedBy: actor.id, decisionNote: note },
    });
    if (updated.count !== 1) return null;
    await tx.auditEvent.create({
      data: { storeId: actor.storeId, actorUserId: actor.id, targetUserId: record.userId,
        action: "OFFLINE_RECEIPT_REVIEWED", details: JSON.stringify({ receiptId: id, decision, note }) },
    });
    return record;
  });
  if (receipt && decision === "RETRY") {
    // Retry never bypasses the original signature, stock, price, cash or permission checks.
    await submitSealedSale(new Request("http://internal/api/offline/sealed-sales", {
      method: "POST", body: receipt.envelope,
    }));
  }
  revalidatePath("/pos-devices/history");
}
