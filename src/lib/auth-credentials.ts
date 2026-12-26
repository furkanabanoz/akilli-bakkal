import "server-only";

import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { clearRateLimit, consumeRateLimit } from "@/lib/rate-limit";

export async function authenticateCredentials(
  credentials?: {
    email?: string;
    password?: string;
  } | null,
) {
  if (
    !credentials?.email ||
    !credentials.password ||
    credentials.password.length > 1024
  ) {
    return null;
  }

  const email = credentials.email.trim().toLowerCase();
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return null;
  }

  const rateLimit = await consumeRateLimit(
    "login",
    email,
    10,
    15 * 60 * 1000,
  );
  if (!rateLimit.allowed) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { email },
  });

  if (!user || !user.active || !user.emailVerified) {
    return null;
  }

  const passwordIsValid = await bcrypt.compare(
    credentials.password,
    user.passwordHash,
  );

  if (!passwordIsValid) {
    return null;
  }

  await clearRateLimit("login", email);

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    storeId: user.storeId,
    authVersion: user.authVersion,
  };
}
