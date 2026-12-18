import { createHash } from "node:crypto";
import { Prisma, type PrismaClient, type StockMovementReason } from "@/generated/prisma/client";
import { removeStockInTransaction, StockError } from "@/lib/stock";
import { normalizeWasteReason } from "@/lib/waste-reasons";

type WasteInput = { storeId: string; userId: string; productId: string; operationId: string; quantity: string; reason: string; note: string };

export async function recordStockWaste(db: PrismaClient, input: WasteInput) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input.operationId)) throw new StockError("INVALID_OPERATION");
  const raw = input.quantity.trim().replace(",", ".");
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(raw)) throw new StockError("INVALID_QUANTITY");
  const quantity = new Prisma.Decimal(raw).toString();
  let detail: ReturnType<typeof normalizeWasteReason>;
  try { detail = normalizeWasteReason(input.reason, input.note); }
  catch (error) {
    const code = error instanceof Error ? error.message : "REASON_REQUIRED";
    if (code === "NOTE_REQUIRED" || code === "NOTE_TOO_LONG") throw new StockError(code);
    throw new StockError("REASON_REQUIRED");
  }
  const digest = (value: string) => createHash("sha256").update(value).digest("hex");
  const auditId = `waste:${digest(`${input.storeId}:${input.operationId}`)}`;
  const payloadHash = digest(JSON.stringify({ productId: input.productId, quantity, reason: input.reason, note: input.note.trim() }));
  return db.$transaction(async tx => {
    const user = await tx.user.findFirst({ where: { id: input.userId, storeId: input.storeId, active: true, role: { in: ["OWNER", "MANAGER"] } }, select: { id: true } });
    if (!user) throw new Error("WASTE_FORBIDDEN");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${auditId}))`;
    const previous = await tx.auditEvent.findUnique({ where: { id: auditId } });
    if (previous) {
      const saved = JSON.parse(previous.details || "{}") as { payloadHash?: string; movementId?: string };
      if (previous.storeId !== input.storeId || previous.actorUserId !== input.userId || previous.action !== "STOCK_WASTE" || saved.payloadHash !== payloadHash || !saved.movementId) throw new StockError("OPERATION_CHANGED");
      const movement = await tx.stockMovement.findFirstOrThrow({ where: { id: saved.movementId, storeId: input.storeId, productId: input.productId, userId: input.userId } });
      return { movementId: movement.id, stockBefore: movement.stockBefore!.toString(), stockAfter: movement.stockAfter!.toString() };
    }
    const result = await removeStockInTransaction(tx, { storeId: input.storeId, userId: input.userId, productId: input.productId, quantity,
      reason: detail.reason as StockMovementReason, note: detail.note });
    await tx.auditEvent.create({ data: { id: auditId, storeId: input.storeId, actorUserId: input.userId, action: "STOCK_WASTE",
      details: JSON.stringify({ productId: input.productId, reason: input.reason, quantity, payloadHash, movementId: result.movementId }) } });
    return result;
  });
}
