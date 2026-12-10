
"use server";

import "server-only";
import { randomBytes, createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { sendPasswordResetEmail } from "@/lib/mail";

export async function requestPasswordReset(email: string) {
  const normalizedEmail = email.trim().toLowerCase();

  if (
    normalizedEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
  ) {
    return { success: false, error: "Geçerli bir e-posta girin." };
  }

  const genericMessage =
    "Bu e-posta kayıtlıysa şifre sıfırlama bağlantısı gönderilecektir.";

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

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

    const appUrl = process.env.APP_URL;

    if (!appUrl) {
      throw new Error("APP_URL tanımlanmamış.");
    }

    const resetUrl = new URL("/reset-password", appUrl);
    resetUrl.searchParams.set("token", rawToken);

    await sendPasswordResetEmail(
      normalizedEmail,
      resetUrl.toString(),
    );

    return { success: true, message: genericMessage };
  } catch (error) {
    await prisma.passwordResetToken.deleteMany({
      where: { token: hashedToken },
    });

    console.error("Şifre sıfırlama isteği hatası:", error);

    return {
      success: false,
      error: "E-posta gönderilemedi. Lütfen tekrar deneyin.",
    };
  }
}
