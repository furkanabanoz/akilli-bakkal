import "dotenv/config";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

async function main() {
  if (!process.env.DIRECT_URL) throw new Error("DATABASE_CONNECTION_REQUIRED");
  const client = new Client({ connectionString: process.env.DIRECT_URL });
  await client.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const root = path.resolve("prisma/migrations");
    const directories = (await readdir(root, { withFileTypes: true })).filter(item => item.isDirectory()).map(item => item.name).sort();
    const result = await client.query<{ migration_name: string; checksum: string; finished_at: Date | null; rolled_back_at: Date | null }>('SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY started_at');
    for (const item of result.rows) {
      if (!item.finished_at || item.rolled_back_at || !directories.includes(item.migration_name)) throw new Error("MIGRATION_HISTORY_MISMATCH");
      const sql = await readFile(path.join(root, item.migration_name, "migration.sql"));
      if (createHash("sha256").update(sql).digest("hex") !== item.checksum) throw new Error("MIGRATION_CHECKSUM_MISMATCH");
    }
    const pending = directories.filter(name => !result.rows.some(item => item.migration_name === name));
    const cash = await client.query('SELECT count(*)::int AS count FROM "CashSession" WHERE "closedAt" IS NULL');
    const duplicate = await client.query('SELECT "storeId" FROM "CashSession" WHERE "closedAt" IS NULL GROUP BY "storeId" HAVING count(*) > 1');
    if (duplicate.rows.length) throw new Error("DUPLICATE_OPEN_CASH_SESSION");
    const index = await client.query("SELECT i.indisvalid, i.indisready, i.indisunique, pg_get_indexdef(i.indexrelid, 1, true) AS key, pg_get_expr(i.indpred, i.indrelid) AS predicate FROM pg_index i WHERE i.indexrelid = to_regclass('public.\"CashSession_one_open_per_store\"') AND i.indrelid = 'public.\"CashSession\"'::regclass");
    if (index.rows.length !== 1 || !index.rows[0].indisvalid || !index.rows[0].indisready || !index.rows[0].indisunique || index.rows[0].key !== '"storeId"' || index.rows[0].predicate !== '("closedAt" IS NULL)') throw new Error("CASH_SESSION_INDEX_INVALID");
    const table = await client.query("SELECT to_regclass('public.\"StockCount\"') IS NOT NULL AS stock_count_exists, to_regclass('public.\"StockCountLine\"') IS NOT NULL AS stock_count_line_exists");
    await client.query("COMMIT");
    if (table.rows[0].stock_count_exists && table.rows[0].stock_count_line_exists) {
      const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL }) });
      try { await Promise.all([prisma.stockCount.findMany({ take: 1, select: { id: true } }), prisma.stockCountLine.findMany({ take: 1, select: { id: true } })]); }
      finally { await prisma.$disconnect(); }
    }
    console.log(JSON.stringify({ historyChecksumsValid: true, applied: result.rows.length, pending, openCashSessions: cash.rows[0].count, openCashIndex: index.rows, tables: table.rows[0] }));
  } finally { await client.end(); }
}
main().catch(() => { console.error("Migration geçmişi veya veritabanı güvenlik kontrolü başarısız; otomatik düzeltme yapılmadı."); process.exitCode = 1; });
