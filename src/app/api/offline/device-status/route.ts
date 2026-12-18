import { createPublicKey, verify } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { signAuthorizationValue } from "@/lib/offline/server-authorization";

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 10_000) return new Response(null, { status: 413 });
  let body: { deviceId: string; timestamp: number; nonce: string; signature: string };
  try {
    body = JSON.parse(raw);
    if (!/^[0-9a-f-]{36}$/i.test(body.deviceId) ||
      typeof body.signature !== "string" || body.signature.length > 200 ||
      typeof body.nonce !== "string" || body.nonce.length > 100 ||
      !Number.isSafeInteger(body.timestamp) || Math.abs(Date.now() - body.timestamp) > 60_000) {
      throw new Error("invalid");
    }
  } catch { return new Response(null, { status: 400 }); }
  const device = await prisma.posDevice.findUnique({
    where: { id: body.deviceId },
    include: { credentials: { include: {
      user: { select: { active: true, emailVerified: true, authVersion: true } },
    } }, staff: true },
  });
  if (!device?.bindingKey) return new Response(null, { status: 403 });
  const message = JSON.stringify([body.deviceId, body.timestamp, body.nonce]);
  if (!verify("sha256", Buffer.from(message), {
    key: createPublicKey({ key: JSON.parse(device.bindingKey), format: "jwk" }), dsaEncoding: "ieee-p1363",
  }, Buffer.from(body.signature, "base64url"))) return new Response(null, { status: 403 });
  const now = Date.now();
  await prisma.posDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date(now) } });
  const revoked = device.credentials.filter((credential) =>
    device.revokedAt || credential.revokedAt || credential.expiresAt.getTime() <= now ||
    !credential.user.active || !credential.user.emailVerified ||
    credential.authVersion !== credential.user.authVersion ||
    !device.staff.some((grant) => grant.userId === credential.userId && !grant.revokedAt &&
      grant.grantedAt <= credential.createdAt)
  ).map((credential) => credential.id);
  return NextResponse.json({ status: signAuthorizationValue({
    purpose: "offline-status", deviceId: device.id, nonce: body.nonce, serverTime: now,
    revoked, deviceRevoked: !!device.revokedAt,
  }) }, { headers: { "Cache-Control": "no-store" } });
}
