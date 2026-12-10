import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import {
  WORKSPACE_ACCESS_COOKIE,
  WORKSPACE_ACCESS_SECONDS,
} from "@/lib/workspace-access-cookie";

type AccessIdentity = { id: string; authVersion: number };

function accessSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is required for workspace access.");
  return secret;
}

function signature(userId: string, authVersion: number, expiresAt: number) {
  return createHmac("sha256", accessSecret())
    .update(`${userId}:${authVersion}:${expiresAt}`)
    .digest("base64url");
}

export function createWorkspaceAccessToken(
  userId: string,
  authVersion: number,
  nowSeconds = Math.floor(Date.now() / 1000),
) {
  const expiresAt = nowSeconds + WORKSPACE_ACCESS_SECONDS;
  return `${expiresAt}.${signature(userId, authVersion, expiresAt)}`;
}

export function verifyWorkspaceAccessToken(
  token: string,
  userId: string,
  authVersion: number,
  nowSeconds = Math.floor(Date.now() / 1000),
) {
  const [expiresAtValue, actualSignature, extra] = token.split(".");
  if (
    extra !== undefined ||
    !/^\d{1,12}$/.test(expiresAtValue ?? "") ||
    !actualSignature
  ) {
    return false;
  }
  const expiresAt = Number(expiresAtValue);
  if (
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= nowSeconds ||
    expiresAt > nowSeconds + WORKSPACE_ACCESS_SECONDS
  ) {
    return false;
  }

  const expected = Buffer.from(
    signature(userId, authVersion, expiresAt),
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
  const expires = new Date(
    (Math.floor(Date.now() / 1000) + WORKSPACE_ACCESS_SECONDS) * 1000,
  );
  (await cookies()).set(
    WORKSPACE_ACCESS_COOKIE,
    createWorkspaceAccessToken(user.id, user.authVersion),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      expires,
    },
  );
}
