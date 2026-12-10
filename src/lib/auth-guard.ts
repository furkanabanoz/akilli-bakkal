import "server-only";

import { cache } from "react";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import type { UserRole } from "@/generated/prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hasWorkspaceAccess } from "@/lib/workspace-access";

export const requireUser = cache(async function requireUser() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    redirect("/login");
  }

  const user = await prisma.user.findUnique({
    where: {
      id: session.user.id,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      storeId: true,
      active: true,
      emailVerified: true,
      authVersion: true,
      store: {
        select: {
          name: true,
        },
      },
    },
  });

  if (
    !user ||
    !user.active ||
    !user.emailVerified ||
    !user.storeId ||
    user.authVersion !== session.user.authVersion
  ) {
    redirect("/login");
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    storeId: user.storeId,
    storeName: user.store.name,
    authVersion: user.authVersion,
  };
});

export async function requireRole(
  allowedRoles: UserRole[],
) {
  const user = await requireUser();

  if (!allowedRoles.includes(user.role)) {
    redirect("/");
  }

  return user;
}

export function safeWorkspaceReturnTo(path: string) {
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    path.startsWith("/unlock")
  ) {
    return "/";
  }
  const url = new URL(path, "http://workspace.local");
  return url.origin === "http://workspace.local"
    ? `${url.pathname}${url.search}`
    : "/";
}

async function requireWorkspaceGrant(
  user: Awaited<ReturnType<typeof requireUser>>,
  returnTo: string,
) {
  if (!(await hasWorkspaceAccess(user))) {
    redirect(
      `/unlock?next=${encodeURIComponent(safeWorkspaceReturnTo(returnTo))}`,
    );
  }
  return user;
}

export async function requireWorkspaceUser(returnTo = "/") {
  return requireWorkspaceGrant(await requireUser(), returnTo);
}

export async function requireWorkspaceRole(
  allowedRoles: UserRole[],
  returnTo = "/",
) {
  return requireWorkspaceGrant(await requireRole(allowedRoles), returnTo);
}