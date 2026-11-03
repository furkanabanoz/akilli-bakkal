import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL tanımlı değil.");
  }

  const adapter = new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });

  try {
    const email = "furkan-abanoz@outlook.com";

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        name: true,
        email: true,
        role: true,
        active: true,
        passwordHash: true,
        store: {
          select: {
            name: true,
          },
        },
      },
    });

    if (!user) {
      console.log("SONUÇ: Kullanıcı bu veritabanında bulunamadı.");
      return;
    }

    console.log("Kullanıcı bulundu: Evet");
    console.log("E-posta eşleşmesi: Evet");
    console.log("Rol:", user.role);
    console.log("Aktif:", user.active);
    console.log("Mağaza:", user.store.name);
    console.log(
      "Hash biçimi:",
      /^\$2[aby]\$\d{2}\$/.test(user.passwordHash)
        ? "bcrypt biçimi"
        : "Beklenmeyen biçim",
    );
    console.log(
      "Hash uzunluğu:",
      user.passwordHash.length,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    "Tanılama başarısız:",
    error instanceof Error ? error.message : "Bilinmeyen hata",
  );
  process.exitCode = 1;
});
