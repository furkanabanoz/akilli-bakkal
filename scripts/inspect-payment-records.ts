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
    const sales = await prisma.$queryRaw`
      SELECT
        s.id,
        s."total",
        s."paymentMethod",
        s."createdAt",
        COUNT(sp.id)::int AS payment_count,
        COALESCE(SUM(sp.amount), 0) AS payment_total
      FROM "Sale" s
      LEFT JOIN "SalePayment" sp ON sp."saleId" = s.id
      GROUP BY s.id
      ORDER BY s."createdAt" DESC
    `;

    console.table(sales);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(console.error);
