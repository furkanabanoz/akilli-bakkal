import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { WORKSPACE_ACCESS_COOKIE } from "@/lib/workspace-access-cookie";

type AccessIdentity = { id: string; authVersion: number };

function accessSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is required for workspace access.");
  return secret;
}

function signature(userId: string, authVersion: number) {
  return createHmac("sha256", accessSecret())
    .update(`${userId}:${authVersion}:workspace-access`)
    .digest("base64url");
}

export function createWorkspaceAccessToken(userId: string, authVersion: number) {
  return `session.${signature(userId, authVersion)}`;
}

export function verifyWorkspaceAccessToken(
  token: string,
  userId: string,
  authVersion: number,
) {
  const [scope, actualSignature, extra] = token.split(".");
  if (scope !== "session" || extra !== undefined || !actualSignature) return false;

  const expected = Buffer.from(
    signature(userId, authVersion),
    "base64url",
  );
  const actual = Buffer.from(actualSignature, "base64url");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function hasWorkspaceAccess(user: AccessIdentity) {
  const token = (await cookies()).get(WORKSPACE_ACCESS_COOKIE)?.value;
  return token
    ? verifyWorkspaceAccessToken(token, user.id, user.authVersion)
    : false;
}

export async function grantWorkspaceAccess(user: AccessIdentity) {
  (await cookies()).set(
    WORKSPACE_ACCESS_COOKIE,
    createWorkspaceAccessToken(user.id, user.authVersion),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
    },
  );
}
