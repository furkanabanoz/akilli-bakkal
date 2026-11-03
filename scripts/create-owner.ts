import "dotenv/config";

import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`${name} ortam değişkeni eksik veya boş.`);
  }

  return value;
}

async function hashPassword(password: string): Promise<string> {
  return await bcrypt.hash(password, 12);
}

async function main(): Promise<void> {
  const storeName = requiredEnv("OWNER_STORE_NAME");
  const ownerName = requiredEnv("OWNER_NAME");
  const ownerEmail = requiredEnv("OWNER_EMAIL").toLowerCase();
  const ownerPassword = process.env.OWNER_PASSWORD;

  if (!ownerPassword || ownerPassword.length < 12) {
    throw new Error(
      "OWNER parolası en az 12 karakter olmalıdır.",
    );
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    throw new Error("Geçerli bir e-posta adresi girilmelidir.");
  }

  // Önceki çalıştırmada kullanıcı oluşturulmuş olabilir.
  // Mevcut hesabı değiştirmeden işlemi sonlandır.
  const existingUser = await prisma.user.findUnique({
    where: { email: ownerEmail },
    select: {
      name: true,
      email: true,
      role: true,
      active: true,
      store: {
        select: {
          name: true,
        },
      },
    },
  });

  if (existingUser) {
    console.log("Bu e-posta adresi zaten kayıtlı.");
    console.log(`Kullanıcı: ${existingUser.name}`);
    console.log(`Rol: ${existingUser.role}`);
    console.log(`Aktif: ${existingUser.active}`);
    console.log(`Mağaza: ${existingUser.store.name}`);
    console.log("Mevcut hesap değiştirilmedi.");
    return;
  }

  const passwordHash = await hashPassword(ownerPassword);

  // Mağaza ve OWNER hesabını tek işlemde oluştur.
  await prisma.$transaction(async (tx) => {
    const store = await tx.store.findFirst({
      where: { name: storeName },
      select: { id: true },
    });

    const selectedStore =
      store ??
      (await tx.store.create({
        data: { name: storeName },
        select: { id: true },
      }));

    await tx.user.create({
      data: {
        name: ownerName,
        email: ownerEmail,
        passwordHash,
        role: "OWNER",
        active: true,
        storeId: selectedStore.id,
      },
    });
  });

  console.log("Mağaza ve OWNER hesabı başarıyla oluşturuldu.");
  console.log(`Mağaza: ${storeName}`);
  console.log(`OWNER e-postası: ${ownerEmail}`);
  console.log("Parola ve parola hash'i gösterilmedi.");
}

main()
  .catch((error: unknown) => {
    console.error("OWNER oluşturma işlemi başarısız oldu.");

    if (error instanceof Error) {
      console.error(error.message);
    } else {
      console.error("Beklenmeyen bir hata oluştu.");
    }

    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
