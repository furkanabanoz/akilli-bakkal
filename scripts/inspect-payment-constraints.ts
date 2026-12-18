import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

async function main() {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DIRECT_URL!,
    }),
  });

  try {
    const indexes = await prisma.$queryRaw`
      SELECT tablename, indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
      AND tablename IN ('SalePayment', 'SaleReturnPayment')
      ORDER BY tablename, indexname
    `;

    const payments = await prisma.$queryRaw`
      SELECT "saleId", method, amount
      FROM "SalePayment"
      ORDER BY "saleId"
    `;

    const returns = await prisma.$queryRaw`
      SELECT "saleReturnId", "salePaymentId", method, amount
      FROM "SaleReturnPayment"
      ORDER BY "saleReturnId"
    `;

    console.log("\nODEME INDEXLERI:");
    console.table(indexes);

    console.log("\nMEVCUT ODEME KAYITLARI:");
    console.table(payments);

    console.log("\nIADE ODEME KAYITLARI:");
    console.table(returns);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(console.error);
