"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";

const page = "/pos-devices";
const managers = ["OWNER", "MANAGER"] as const;

function deviceIdFrom(form: FormData) {
  const id = form.get("deviceId");
  if (typeof id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    redirect(page + "?error=validation");
  }
  return id;
}

export async function registerPosDevice(form: FormData) {
  const actor = await requireRole([...managers]);
  await requireCommercialWrite(actor.storeId, "POS");
  const value = form.get("name");
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > 100) redirect(page + "?error=validation");

  await prisma.$transaction(async (tx) => {
    const device = await tx.posDevice.create({ data: { storeId: actor.storeId, name } });
    await tx.auditEvent.create({
      data: { storeId: actor.storeId, actorUserId: actor.id, action: "POS_DEVICE_REGISTERED",
        details: JSON.stringify({ deviceId: device.id }) },
    });
  });
  revalidatePath(page);
}

export async function grantPosDeviceStaff(form: FormData) {
  const actor = await requireRole([...managers]);
  await requireCommercialWrite(actor.storeId, "POS");
  const deviceId = deviceIdFrom(form);
  const userId = form.get("userId");
  if (typeof userId !== "string" || !userId || userId.length > 100) {
    redirect(page + "?error=validation");
  }

  const changed = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "PosDevice"
      WHERE "id" = ${deviceId}::uuid AND "storeId" = ${actor.storeId} AND "revokedAt" IS NULL
      FOR UPDATE
    `;
    if (!rows.length) return false;
    const user = await tx.user.findFirst({
      where: { id: userId, storeId: actor.storeId, active: true, emailVerified: true },
      select: { id: true },
    });
    if (!user) return false;
    const scope = { storeId: actor.storeId, deviceId, userId };
    const where = { storeId_deviceId_userId: scope };
    const existing = await tx.posDeviceStaff.findUnique({ where });
    if (existing && !existing.revokedAt) return true;

    await tx.posDeviceStaff.upsert({
      where,
      create: scope,
      update: { revokedAt: null, grantedAt: new Date() },
    });
    await tx.auditEvent.create({
      data: { storeId: actor.storeId, actorUserId: actor.id, targetUserId: userId,
        action: "POS_DEVICE_STAFF_GRANTED", details: JSON.stringify({ deviceId }) },
    });
    return true;
  });
  if (!changed) redirect(page + "?error=unavailable");
  revalidatePath(page);
}

export async function revokePosDevice(form: FormData) {
  const actor = await requireRole([...managers]);
  const id = deviceIdFrom(form);
  await prisma.$transaction(async (tx) => {
    const result = await tx.posDevice.updateMany({
      where: { id, storeId: actor.storeId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count === 0) return;
    await tx.auditEvent.create({
      data: { storeId: actor.storeId, actorUserId: actor.id,
        action: "POS_DEVICE_REVOKED", details: JSON.stringify({ deviceId: id }) },
    });
  });
  revalidatePath(page);
}

export async function revokePosDeviceStaff(form: FormData) {
  const actor = await requireRole([...managers]);
  const deviceId = deviceIdFrom(form);
  const userId = form.get("userId");
  if (typeof userId !== "string" || !userId || userId.length > 100) {
    redirect(page + "?error=validation");
  }

  await prisma.$transaction(async (tx) => {
    const result = await tx.posDeviceStaff.updateMany({
      where: { storeId: actor.storeId, deviceId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count === 0) return;
    await tx.auditEvent.create({
      data: {
        storeId: actor.storeId,
        actorUserId: actor.id,
        targetUserId: userId,
        action: "POS_DEVICE_STAFF_REVOKED",
        details: JSON.stringify({ deviceId }),
      },
    });
  });
  revalidatePath(page);
}
