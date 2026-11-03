import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { addStock, removeStock, StockError } from "../src/lib/stock";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

let failed = 0;

function check(name: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "OK  " : "HATA"} ${name}${detail ? " -> " + detail : ""}`);
}

async function expectError(name: string, code: string, run: () => Promise<unknown>) {
  try {
    await run();
    check(name, false, "hata bekleniyordu ama işlem başarılı oldu");
  } catch (error) {
    const got = error instanceof StockError ? error.code : String(error);
    check(name, got === code, `beklenen ${code}, gelen ${got}`);
  }
}

async function main() {
  const owner = await prisma.user.findFirst({ where: { role: "OWNER" } });
  if (!owner) throw new Error("OWNER kullanıcı bulunamadı.");

  const base = { storeId: owner.storeId, userId: owner.id };

  const product = await prisma.product.create({
    data: {
      name: "__stok_testi__",
      salePrice: 1,
      unit: "PIECE",
      storeId: owner.storeId,
    },
  });
  const baseP = { ...base, productId: product.id };

  try {
    const a = await addStock(prisma, { ...baseP, quantity: "10" });
    check("Giriş +10", a.stockBefore === "0" && a.stockAfter === "10", `${a.stockBefore} -> ${a.stockAfter}`);

    const r = await removeStock(prisma, { ...baseP, quantity: "3", reason: "DAMAGED" });
    check("Çıkış -3 (hasarlı)", r.stockAfter === "7", `${r.stockBefore} -> ${r.stockAfter}`);

    await expectError("Fazla çıkış engelleniyor", "INSUFFICIENT_STOCK", () =>
      removeStock(prisma, { ...baseP, quantity: "100", reason: "WASTE" }),
    );

    await expectError("'Diğer' açıklamasız engelleniyor", "NOTE_REQUIRED", () =>
      removeStock(prisma, { ...baseP, quantity: "1", reason: "OTHER" }),
    );

    await expectError("Adet ürüne küsurat engelleniyor", "INVALID_UNIT_QUANTITY", () =>
      addStock(prisma, { ...baseP, quantity: "1,5" }),
    );

    await expectError("Negatif/sıfır miktar engelleniyor", "INVALID_QUANTITY", () =>
      addStock(prisma, { ...baseP, quantity: "0" }),
    );

    // Eşzamanlılık: stok 7, iki kişi aynı anda 5 çıkarmaya çalışıyor.
    const results = await Promise.allSettled([
      removeStock(prisma, { ...baseP, quantity: "5", reason: "EXPIRED" }),
      removeStock(prisma, { ...baseP, quantity: "5", reason: "EXPIRED" }),
    ]);
    const ok = results.filter((x) => x.status === "fulfilled").length;
    check("Eşzamanlı çıkışta yalnızca biri başarılı", ok === 1, `${ok} başarılı`);

    const inv = await prisma.inventory.findUnique({ where: { productId: product.id } });
    check("Son stok 2 ve negatif değil", inv?.quantity.toString() === "2", inv?.quantity.toString());

    const count = await prisma.stockMovement.count({ where: { productId: product.id } });
    check("Hareket kaydı sayısı 3", count === 3, String(count));
  } finally {
    await prisma.stockMovement.deleteMany({ where: { productId: product.id } });
    await prisma.inventory.deleteMany({ where: { productId: product.id } });
    await prisma.product.delete({ where: { id: product.id } });
    console.log("\nTest ürünü temizlendi.");
  }

  console.log(failed === 0 ? "\nTÜM TESTLER GEÇTİ" : `\n${failed} TEST BAŞARISIZ`);
}

main()
  .catch((e) => {
    console.error("Test hatası:", e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());