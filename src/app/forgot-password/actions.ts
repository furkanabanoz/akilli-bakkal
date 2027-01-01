
"use server";

import "server-only";
import { randomBytes, createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { sendPasswordResetEmail } from "@/lib/mail";
import { consumeRateLimit } from "@/lib/rate-limit";
import { getAppUrl } from "@/lib/app-url";
import { accountEmailAvailabilityError } from "@/lib/account-email-readiness";

export async function requestPasswordReset(email: string) {
  if (typeof email !== "string") {
    return { success: false, error: "Geçerli bir e-posta girin." };
  }

  const normalizedEmail = email.trim().toLowerCase();

  if (
    normalizedEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
  ) {
    return { success: false, error: "Geçerli bir e-posta girin." };
  }

  const availabilityError = accountEmailAvailabilityError();
  if (availabilityError) return { success: false, error: availabilityError };

  const genericMessage =
    "Bu e-posta kayıtlıysa şifre sıfırlama bağlantısı gönderilecektir.";

  let user;
  try {
    const rateLimit = await consumeRateLimit(
      "password-reset",
      normalizedEmail,
      3,
      60 * 60 * 1000,
    );
    if (!rateLimit.allowed) {
      return { success: true, message: genericMessage };
    }

    user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    } catch (error) {
    const prismaError = error as {
      code?: string;
      meta?: {
        modelName?: string;
        column?: string;
        table?: string;
        target?: string | string[];
      };
    };

    console.error("Password reset request preparation failed.", {
  errorName: error instanceof Error ? error.name : "UnknownError",
  errorCode: prismaError?.code,
});

    return {
      success: false,
      error: "Şifre sıfırlama isteği şu anda işlenemiyor. Lütfen daha sonra tekrar deneyin.",
    };
  }

  if (!user || !user.active) {
    return { success: true, message: genericMessage };
  }

  const rawToken = randomBytes(32).toString("hex");
  const hashedToken = createHash("sha256")
    .update(rawToken)
    .digest("hex");

  try {
    await prisma.passwordResetToken.deleteMany({
      where: { userId: user.id },
    });

    await prisma.passwordResetToken.create({
      data: {
        token: hashedToken,
        userId: user.id,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });

    const resetUrl = new URL("/reset-password", getAppUrl());
    resetUrl.hash = new URLSearchParams({ token: rawToken }).toString();

    await sendPasswordResetEmail(
      normalizedEmail,
      resetUrl.toString(),
    );

    return { success: true, message: genericMessage };
  } catch (error) {
    try {
      await prisma.passwordResetToken.deleteMany({
        where: { token: hashedToken },
      });
    } catch (cleanupError) {
      console.error("Password reset token cleanup failed.", {
        errorName:
          cleanupError instanceof Error
            ? cleanupError.name
            : "UnknownError",
      });
    }

    console.error("Password reset processing failed.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return { success: true, message: genericMessage };
  }
}
