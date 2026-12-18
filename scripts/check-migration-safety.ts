import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

async function main() {
  const url = process.env.DIRECT_URL;
  if (!url) throw new Error("DIRECT_URL bulunamadı.");

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  try {
    const checks = await prisma.$queryRaw`
      SELECT
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
          AND table_name = 'PosDevice'
          AND column_name = 'bindingKey'
        ) AS binding_key_exists,

        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
          AND table_name = 'Store'
          AND column_name = 'privacyPasswordHash'
        ) AS privacy_column_exists,

        EXISTS (
          SELECT 1 FROM pg_indexes
          WHERE schemaname = 'public'
          AND indexname = 'User_storeId_id_key'
        ) AS user_unique_index_exists,

        (
          SELECT COUNT(*)
          FROM (
            SELECT "storeId", id
            FROM "User"
            GROUP BY "storeId", id
            HAVING COUNT(*) > 1
          ) duplicates
        ) AS duplicate_user_keys,

        EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public'
          AND table_name = '_prisma_migrations'
        ) AS migration_history_exists
    `;

    console.log("\nMIGRATION GUVENLIK KONTROLU:");
    console.table(checks);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(console.error);
