
"use server";

import "server-only";
import { createHash } from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";

export async function resetPassword(
  token: string,
  password: string,
) {
  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token) ||
    typeof password !== "string" ||
    password.length < 10 ||
    password.length > 128
  ) {
    return {
      success: false,
      error: "Geçersiz bağlantı veya şifre. Şifreniz en az 10 karakter olmalı.",
    };
  }

  const hashedToken = createHash("sha256")
    .update(token)
    .digest("hex");

  const passwordHash = await bcrypt.hash(password, 12);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const resetToken = await tx.passwordResetToken.findUnique({
        where: { token: hashedToken },
      });

      if (!resetToken || resetToken.expiresAt <= new Date()) {
        return false;
      }

      // Serialize password reset with account activation on the user row.
      const active = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${resetToken.userId} AND active=true FOR UPDATE`;
      if (active.length !== 1) return false;
      const deleted = await tx.passwordResetToken.deleteMany({
        where: {
          token: hashedToken,
          userId: resetToken.userId,
          expiresAt: { gt: new Date() },
        },
      });

      if (deleted.count !== 1) {
        return false;
      }

      await tx.user.update({
        where: { id: resetToken.userId },
        data: {
          passwordHash,
          authVersion: { increment: 1 },
        },
      });

      return true;
    });

    if (!result) {
      return {
        success: false,
        error: "Bağlantı geçersiz veya süresi dolmuş.",
      };
    }

    return { success: true };
  } catch (error) {
    console.error("Şifre değiştirme hatası.", { name: error instanceof Error ? error.name : "Unknown" });

    return {
      success: false,
      error: "Şifre değiştirilemedi. Tekrar deneyin.",
    };
  }
}
