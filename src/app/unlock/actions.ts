"use server";

import "server-only";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { requireUser, safeWorkspaceReturnTo } from "@/lib/auth-guard";
import { clearRateLimit, consumeRateLimit } from "@/lib/rate-limit";
import { grantWorkspaceAccess } from "@/lib/workspace-access";
import { prisma } from "@/lib/prisma";

function field(formData: FormData, key: string, maxLength: number) {
  const value = formData.get(key);
  return typeof value === "string" ? value.slice(0, maxLength) : "";
}

function unlockUrl(next: string, error: "invalid" | "limited") {
  return `/unlock?next=${encodeURIComponent(next)}&error=${error}`;
}

export async function unlockWorkspace(formData: FormData) {
  const user = await requireUser();
  const next = safeWorkspaceReturnTo(field(formData, "next", 2048));
  const password = field(formData, "password", 1024);
  const limit = await consumeRateLimit(
    "workspace-unlock",
    user.id,
    5,
    15 * 60 * 1000,
  );
  if (!limit.allowed) redirect(unlockUrl(next, "limited"));
  if (!password) redirect(unlockUrl(next, "invalid"));

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      passwordHash: true,
      authVersion: true,
      active: true,
      emailVerified: true,
    },
  });
  if (
    !account ||
    !account.active ||
    !account.emailVerified ||
    account.authVersion !== user.authVersion ||
    !(await bcrypt.compare(password, account.passwordHash))
  ) {
    redirect(unlockUrl(next, "invalid"));
  }

  await clearRateLimit("workspace-unlock", user.id);
  await grantWorkspaceAccess({
    id: user.id,
    authVersion: account.authVersion,
  });
  redirect(next);
}
