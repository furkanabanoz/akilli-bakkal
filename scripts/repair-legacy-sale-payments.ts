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
    await prisma.$transaction(async (tx) => {
      const invalid = await tx.$queryRaw<{ count: bigint }[]>`
        SELECT COUNT(*) AS count
        FROM "Sale" s
        WHERE NOT EXISTS (
          SELECT 1 FROM "SalePayment" sp
          WHERE sp."saleId" = s.id
        )
        AND (
          s."paymentMethod"::text NOT IN ('CASH', 'CARD', 'CREDIT')
          OR s.total < 0
        )
      `;

      if (invalid[0].count > BigInt(0)) {
        throw new Error("Desteklenmeyen ödeme yöntemi veya tutar bulundu. İşlem iptal edildi.");
      }

      const inserted = await tx.$queryRaw`
        INSERT INTO "SalePayment"
          ("id", "storeId", "saleId", "method", "amount")
        SELECT
          'legacy_sale_payment_' || s.id,
          s."storeId",
          s.id,
          s."paymentMethod",
          s.total
        FROM "Sale" s
        WHERE NOT EXISTS (
          SELECT 1
          FROM "SalePayment" sp
          WHERE sp."saleId" = s.id
        )
        ON CONFLICT ("saleId", method) DO NOTHING
        RETURNING id, "saleId", method, amount
      `;

      console.log("\nEKLENEN ÖDEME KAYITLARI:");
      console.table(inserted);

      const verification = await tx.$queryRaw`
        SELECT
          (SELECT COUNT(*) FROM "Sale") AS sales,
          (SELECT COUNT(DISTINCT "saleId") FROM "SalePayment") AS covered_sales,
          (SELECT COUNT(*) FROM "SalePayment") AS payment_records
      `;

      console.log("\nSON KONTROL:");
      console.table(verification);
    });

    console.log("\nİŞLEM BAŞARIYLA TAMAMLANDI.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("\nİŞLEM BAŞARISIZ. Transaction geri alındı:", error);
  process.exitCode = 1;
});
