import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

async function main() {
  const url = process.env.DIRECT_URL;
  if (!url) throw new Error("DIRECT_URL bulunamadı");

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  try {
    const result = await prisma.$queryRaw`
      SELECT
        table_name,
        COUNT(*)::int AS column_count
      FROM information_schema.columns
      WHERE table_schema = 'public'
      GROUP BY table_name
      ORDER BY table_name
    `;

    console.table(result);

    const history = await prisma.$queryRaw`
      SELECT COUNT(*)::int AS migration_count
      FROM information_schema.tables
      WHERE table_schema = 'public'
      AND table_name = '_prisma_migrations'
    `;

    console.log("Migration geçmişi:", history);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(console.error);
