"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { lockProcurementOrder } from "@/lib/procurement";
import { verifyDraftProof } from "@/lib/smart-assistant/draft-proof";
import { parsePositiveQuantity } from "@/lib/smart-assistant/money";

const path = "/purchases/orders";

export async function createProcurementDraft(form: FormData) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(user.storeId, "SUPPLIERS");
  const supplierId = String(form.get("supplierId") ?? "");
  const assistantPlan = verifyDraftProof(form.get("assistantProof"), { storeId: user.storeId, userId: user.id }, supplierId);
  if (form.has("assistantProof") && !assistantPlan) redirect(path + "?error=proof");
  const reference = String(form.get("reference") ?? "").trim();
  const productIds = form.getAll("productId").map(String);
  const quantities = form.getAll("quantity").map(item =>
    typeof item === "string" && item.trim() === ""
      ? ""
      : parsePositiveQuantity(item)?.toString() ?? "invalid",
  );
  const date = String(form.get("expectedAt") ?? "");
  const expectedAt = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + "T00:00:00Z") : null;
  const lines = productIds.map((productId, index) => ({ productId, quantity: quantities[index] }))
    .filter(line => line.productId || line.quantity);
  if (!reference || reference.length > 100 || !supplierId || productIds.length !== quantities.length ||
    !lines.length || lines.length > 50 || new Set(lines.map(line => line.productId)).size !== lines.length ||
    lines.some(line => !line.productId || !/^\d{1,8}(\.\d{1,3})?$/.test(line.quantity) || Number(line.quantity) <= 0) ||
    (date && (!expectedAt || !Number.isFinite(expectedAt.getTime()) || expectedAt.toISOString().slice(0, 10) !== date))) {
    redirect(path + "?error=validation");
  }
  try {
    await prisma.$transaction(async tx => {
      const supplier = await tx.supplier.findFirst({ where: { id: supplierId, storeId: user.storeId, active: true } });
      const products = await tx.product.findMany({ where: { id: { in: lines.map(line => line.productId) },
        storeId: user.storeId, active: true }, select: { id: true, unit: true } });
      if (!supplier || products.length !== lines.length) redirect(path + "?error=validation");
      const data = lines.map(line => {
        const unit = products.find(product => product.id === line.productId)!.unit;
        const quantity = new Prisma.Decimal(line.quantity);
        if (unit === "PIECE" && !quantity.isInteger()) redirect(path + "?error=validation");
        return { productId: line.productId, unit, quantity };
      });
      const order = await tx.procurementOrder.create({
        data: { storeId: user.storeId, supplierId, reference, expectedAt, lines: { create: data } },
      });
      await tx.auditEvent.create({ data: { storeId: user.storeId, actorUserId: user.id,
        action: "PROCUREMENT_DRAFT_CREATED", details: JSON.stringify({ orderId: order.id }) } });
      if (assistantPlan) {
        if (assistantPlan.expiresAt <= Date.now()) redirect(path + "?error=proof");
        await tx.assistantDraftConsumption.create({
          data: {
            proofId: assistantPlan.proofId,
            storeId: user.storeId,
            userId: user.id,
            orderId: order.id,
            expiresAt: new Date(assistantPlan.expiresAt),
          },
        });
        await tx.auditEvent.create({ data: { storeId: user.storeId, actorUserId: user.id,
          action: "SMART_ASSISTANT_DRAFT_CREATED", details: JSON.stringify({ orderId: order.id, proofId: assistantPlan.proofId, proposed: assistantPlan.lines }) } });
      }
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") redirect(path + (assistantPlan ? "?error=proof-or-duplicate" : "?error=duplicate"));
    throw error;
  }
  revalidatePath(path);
  redirect(path + "?saved=1");
}

export async function changeProcurementStatus(form: FormData) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(user.storeId, "SUPPLIERS");
  const orderId = String(form.get("orderId") ?? "");
  const command = form.get("command");
  if (!orderId || (command !== "approve" && command !== "cancel")) redirect(path + "?error=validation");
  try {
    await prisma.$transaction(async tx => {
      await lockProcurementOrder(tx, user.storeId, orderId);
      const result = await tx.procurementOrder.updateMany({
        where: { id: orderId, storeId: user.storeId, status: command === "approve" ? "DRAFT" : { in: ["DRAFT", "APPROVED", "PARTIAL"] },
          ...(command === "approve" ? { supplier: { active: true } } : {}) },
        data: command === "approve" ? { status: "APPROVED", approvedAt: new Date() } : { status: "CANCELLED" },
      });
      if (!result.count) throw new Error("INVALID_PROCUREMENT_ORDER");
      await tx.auditEvent.create({ data: { storeId: user.storeId, actorUserId: user.id,
        action: command === "approve" ? "PROCUREMENT_APPROVED" : "PROCUREMENT_CANCELLED", details: JSON.stringify({ orderId }) } });
    });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_PROCUREMENT_ORDER") redirect(path + "?error=state");
    throw error;
  }
  revalidatePath(path);
  redirect(path + "?saved=1");
}
