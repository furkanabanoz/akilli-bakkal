"use server";

import "server-only";
import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit } from "@/lib/rate-limit";
import { sendEmailVerificationEmail } from "@/lib/mail";
import { getAppUrl } from "@/lib/app-url";
import { accountEmailAvailabilityError } from "@/lib/account-email-readiness";

const genericMessage =
  "Kayıt isteğiniz alındı. E-posta adresi uygunsa doğrulama bağlantısı gönderilecektir.";

function isUniqueConstraintError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function isValidEmail(email: string) {
  return (
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

function createTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

async function sendVerification(email: string, rawToken: string) {
  const verificationUrl = new URL("/verify-email", getAppUrl());
  verificationUrl.hash = new URLSearchParams({ token: rawToken }).toString();
  await sendEmailVerificationEmail(email, verificationUrl.toString());
}

export async function registerStore(input: {
  storeName: string;
  name: string;
  email: string;
  password: string;
}) {
  if (
    !input ||
    typeof input.storeName !== "string" ||
    typeof input.name !== "string" ||
    typeof input.email !== "string" ||
    typeof input.password !== "string"
  ) {
    return {
      success: false,
      error: "Kayıt bilgileri geçersiz.",
    };
  }

  const storeName = input.storeName.trim();
  const name = input.name.trim();
  const email = normalizeEmail(input.email);
  const password = input.password;

  if (
    storeName.length < 2 ||
    storeName.length > 120 ||
    name.length < 2 ||
    name.length > 100 ||
    !isValidEmail(email) ||
    password.length < 10 ||
    password.length > 128
  ) {
    return {
      success: false,
      error: "Bilgileri kontrol edin. Parola 10-128 karakter olmalıdır.",
    };
  }

  const availabilityError = accountEmailAvailabilityError();
  if (availabilityError) return { success: false, error: availabilityError };

  const rateLimit = await consumeRateLimit(
    "store-registration",
    email,
    3,
    60 * 60 * 1000,
  );
  if (!rateLimit.allowed) {
    return { success: true, message: genericMessage };
  }

  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existingUser) {
    return { success: true, message: genericMessage };
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = createTokenHash(rawToken);

  try {
    await prisma.$transaction(async (tx) => {
      const store = await tx.store.create({
        data: { name: storeName },
        select: { id: true },
      });
      const owner = await tx.user.create({
        data: {
          name,
          email,
          passwordHash,
          role: "OWNER",
          active: true,
          emailVerified: false,
          storeId: store.id,
        },
        select: { id: true },
      });

      await tx.emailVerificationToken.create({
        data: {
          token: tokenHash,
          userId: owner.id,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { success: true, message: genericMessage };
    }

    throw error;
  }

  try {
    await sendVerification(email, rawToken);
  } catch (error) {
    console.error("Store verification email delivery failed.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }

  return { success: true, message: genericMessage };
}

export async function resendVerificationEmail(emailInput: string) {
  if (typeof emailInput !== "string") {
    return { success: false, error: "Geçerli bir e-posta girin." };
  }

  const email = normalizeEmail(emailInput);
  if (!isValidEmail(email)) {
    return { success: false, error: "Geçerli bir e-posta girin." };
  }

  const availabilityError = accountEmailAvailabilityError();
  if (availabilityError) return { success: false, error: availabilityError };

  const rateLimit = await consumeRateLimit(
    "email-verification",
    email,
    3,
    60 * 60 * 1000,
  );
  if (!rateLimit.allowed) {
    return { success: true, message: genericMessage };
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, emailVerified: true },
  });
  if (!user || user.emailVerified) {
    return { success: true, message: genericMessage };
  }

  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = createTokenHash(rawToken);
  await prisma.$transaction(async (tx) => {
    await tx.emailVerificationToken.deleteMany({
      where: { userId: user.id },
    });
    await tx.emailVerificationToken.create({
      data: {
        token: tokenHash,
        userId: user.id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
  });

  try {
    await sendVerification(email, rawToken);
  } catch (error) {
    console.error("Store verification email delivery failed.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }

  return { success: true, message: genericMessage };
}

export async function verifyEmail(token: string) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return {
      success: false,
      error: "Bağlantı geçersiz veya süresi dolmuş.",
    };
  }

  const tokenHash = createTokenHash(token);
  const now = new Date();
  const verified = await prisma.$transaction(async (tx) => {
    const verification = await tx.emailVerificationToken.findFirst({
      where: { token: tokenHash, expiresAt: { gt: now } },
      select: { id: true, userId: true },
    });
    if (!verification) {
      return false;
    }

    const deleted = await tx.emailVerificationToken.deleteMany({
      where: { id: verification.id, expiresAt: { gt: now } },
    });
    if (deleted.count !== 1) {
      return false;
    }

    await tx.user.update({
      where: { id: verification.userId },
      data: {
        emailVerified: true,
        authVersion: { increment: 1 },
      },
    });
    return true;
  });

  return verified
    ? { success: true }
    : {
        success: false,
        error: "Bağlantı geçersiz veya süresi dolmuş.",
      };
}
