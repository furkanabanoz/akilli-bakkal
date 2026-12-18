import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

async function main() {
  const url = process.env.DIRECT_URL;

  if (!url) throw new Error("DIRECT_URL bulunamadı.");

  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({ adapter });

  try {
    const result = await prisma.$queryRaw`
      SELECT
        to_regclass('public._prisma_migrations')::text AS migration_table,
        to_regclass('public."PosDevice"')::text AS pos_device,
        to_regclass('public."PosDeviceStaff"')::text AS pos_device_staff,
        to_regclass('public."OfflineCredential"')::text AS offline_credential,
        to_regclass('public."OfflineReceipt"')::text AS offline_receipt,
        to_regclass('public."User"')::text AS users,
        to_regclass('public."Sale"')::text AS sales,
        to_regclass('public."CashSession"')::text AS cash_sessions
    `;

    console.log("\nVERITABANI TABLO DURUMU:\n");
    console.table(result);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(console.error);
