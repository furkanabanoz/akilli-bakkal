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
    const missing = await prisma.$queryRaw`
      SELECT
        s.id,
        s."storeId",
        s.total,
        s."paymentMethod",
        COUNT(sp.id)::int AS payment_count
      FROM "Sale" s
      LEFT JOIN "SalePayment" sp ON sp."saleId" = s.id
      GROUP BY s.id
      HAVING COUNT(sp.id) = 0
      ORDER BY s."createdAt"
    `;

    const returnLinks = await prisma.$queryRaw`
      SELECT
        rp.id,
        rp."saleReturnId",
        rp."salePaymentId",
        rp.method,
        rp.amount,
        sp.id IS NOT NULL AS payment_exists,
        sp."saleId" AS linked_sale_id
      FROM "SaleReturnPayment" rp
      LEFT JOIN "SalePayment" sp
        ON sp.id = rp."salePaymentId"
      ORDER BY rp."saleReturnId"
    `;

    console.log("\nODEME KAYDI EKSIK SATISLAR:");
    console.table(missing);

    console.log("\nIADE ODEME BAGLANTILARI:");
    console.table(returnLinks);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(console.error);
