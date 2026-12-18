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
    const result = await prisma.$queryRaw`
      SELECT
        (SELECT COUNT(*) FROM "Sale") AS sales,
        (SELECT COUNT(*) FROM "SalePayment") AS sale_payments,
        (SELECT COUNT(*) FROM "SaleReturn") AS returns,
        (SELECT COUNT(*) FROM "SaleReturnPayment") AS return_payments
    `;

    console.table(result);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(console.error);
