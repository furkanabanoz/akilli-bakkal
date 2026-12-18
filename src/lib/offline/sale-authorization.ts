import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { SignedOfflineSale } from "./authorization-types";
import { verifySignedOfflineSale } from "./server-authorization";

export async function requireOfflineSaleActor(sale: SignedOfflineSale) {
  const grant = verifySignedOfflineSale(sale);
  const user = await prisma.user.findFirst({
    where: { id: grant.userId, storeId: grant.storeId, active: true,
      emailVerified: true, authVersion: grant.authVersion },
    select: { id: true, name: true, email: true, role: true, storeId: true,
      authVersion: true, store: { select: { name: true } } },
  });
  if (!user) throw new Error("OFFLINE_STAFF_NOT_AUTHORIZED");
  return { ...user, storeName: user.store.name };
}

export async function lockOfflineSaleAuthorization(tx: Prisma.TransactionClient, sale: SignedOfflineSale) {
  const grant = verifySignedOfflineSale(sale);
  const device = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "PosDevice"
    WHERE "id" = ${grant.deviceId}::uuid AND "storeId" = ${grant.storeId} AND "revokedAt" IS NULL
    FOR UPDATE
  `;
  if (device.length !== 1) throw new Error("OFFLINE_DEVICE_REVOKED");
  const staff = await tx.$queryRaw<{ userId: string }[]>`
    SELECT "userId" FROM "PosDeviceStaff"
    WHERE "deviceId" = ${grant.deviceId}::uuid AND "storeId" = ${grant.storeId}
      AND "userId" = ${grant.userId} AND "revokedAt" IS NULL
    FOR UPDATE
  `;
  if (staff.length !== 1) throw new Error("OFFLINE_STAFF_NOT_AUTHORIZED");
  const credential = await tx.offlineCredential.findFirst({
    where: { id: grant.id, deviceId: grant.deviceId, userId: grant.userId,
      storeId: grant.storeId, authVersion: grant.authVersion, signingKey: grant.signingKey,
      revokedAt: null, expiresAt: new Date(grant.expiresAt) },
  });
  const assignment = await tx.posDeviceStaff.findUnique({
    where: { storeId_deviceId_userId: {
      storeId: grant.storeId, deviceId: grant.deviceId, userId: grant.userId,
    } },
  });
  const user = await tx.user.findFirst({
    where: { id: grant.userId, storeId: grant.storeId, active: true,
      emailVerified: true, authVersion: grant.authVersion },
  });
  if (!credential || !user || !assignment || assignment.grantedAt > credential.createdAt) {
    throw new Error("OFFLINE_STAFF_NOT_AUTHORIZED");
  }
  // An expired authorization cannot be trusted to date a newly submitted sale.
  // Keep the receipt for manager review instead of silently accepting it.
  if (grant.expiresAt <= Date.now()) throw new Error("OFFLINE_AUTHORIZATION_EXPIRED");
}
