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
    const owners = await prisma.user.findMany({
      where: { role: "OWNER" },
      select: {
        name: true,
        role: true,
        active: true,
        store: {
          select: {
            name: true,
          },
        },
      },
    });

    console.log("OWNER sayısı:", owners.length);

    for (const owner of owners) {
      console.log("Ad:", owner.name);
      console.log("Rol:", owner.role);
      console.log("Aktif:", owner.active);
      console.log("Mağaza:", owner.store.name);
      console.log("---");
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Tanılama başarısız:");

  if (error instanceof Error) {
    console.error(error.stack ?? error.message);
  } else {
    console.error(error);
  }

  process.exitCode = 1;
});
