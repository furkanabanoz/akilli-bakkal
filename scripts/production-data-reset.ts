import "dotenv/config";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Client } from "pg";
import { createBackup } from "../src/lib/backup/archive";
import { requireResetTestTarget, verifyResetTestIdentity } from "./reset-target";

const execute = promisify(execFile);
const quote = (identifier: string) => '"' + identifier.replaceAll('"', '""') + '"';
const table = (name: string) => `public.${quote(name)}`;
const scoped = 'r."storeId" = $1';
const childOf = (parent: string, key: string, parentScope = scoped) =>
  `r.${quote(key)} IN (SELECT r.id FROM ${table(parent)} r WHERE ${parentScope})`;
const order: [string, string][] = [
  ["CashMovement", scoped], ["OfflineReceipt", scoped], ["OfflineCredential", scoped],
  ["JournalLine", childOf("JournalEntry", "journalEntryId")], ["JournalEntry", scoped],
  ["PartyPositionEvent", childOf("PartyPosition", "positionId")], ["PartyPosition", scoped],
  ["StockCountLine", childOf("StockCount", "stockCountId")], ["StockCount", scoped],
  ["CustomerLedgerEntry", scoped], ["SupplierLedgerEntry", scoped],
  ["ProductCreditSettlementLine", childOf("ProductCreditSettlement", "settlementId")],
  ["ProductCreditSettlement", scoped], ["ProductCreditLine", scoped],
  ["SaleReturnPayment", scoped], ["SaleReturnItem", childOf("SaleReturn", "returnId")],
  ["StockMovement", scoped], ["SalePayment", scoped], ["SaleReturn", scoped],
  ["SaleItem", childOf("Sale", "saleId")], ["Sale", scoped],
  ["ProcurementReceipt", childOf("Purchase", "purchaseId")], ["ProcurementOrderLine", childOf("ProcurementOrder", "orderId")],
  ["PurchaseItem", childOf("Purchase", "purchaseId")], ["Purchase", scoped], ["ProcurementOrder", scoped],
  ["Expense", scoped], ["CashSession", scoped], ["Campaign", scoped], ["PosFavoriteSet", scoped],
  ["Inventory", scoped], ["ProductPackage", scoped], ["ProductBarcode", scoped],
  ["Product", scoped], ["Category", scoped], ["Customer", scoped], ["Supplier", scoped],
];
const scopes = new Map(order);

async function counts(db: Client, store: string) {
  const result: Record<string, number> = {};
  for (const [name, scope] of order) {
    const { rows } = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM ${table(name)} r WHERE ${scope}`, [store],
    );
    result[name] = rows[0].count;
  }
  return result;
}

async function rejectForeignReferences(db: Client, store: string) {
  const { rows } = await db.query<{
    parent: string; child: string; schema: string; parentkeys: string[]; childkeys: string[];
  }>(`
    SELECT p.relname AS parent, c.relname AS child, cn.nspname AS schema,
      array_agg(pa.attname::text ORDER BY k.ordinality) AS parentkeys,
      array_agg(ca.attname::text ORDER BY k.ordinality) AS childkeys
    FROM pg_constraint f JOIN pg_class p ON p.oid=f.confrelid
    JOIN pg_class c ON c.oid=f.conrelid
    JOIN pg_namespace pn ON pn.oid=p.relnamespace
    JOIN pg_namespace cn ON cn.oid=c.relnamespace
    CROSS JOIN LATERAL unnest(f.confkey, f.conkey) WITH ORDINALITY AS k(pk, ck, ordinality)
    JOIN pg_attribute pa ON pa.attrelid=p.oid AND pa.attnum=k.pk
    JOIN pg_attribute ca ON ca.attrelid=c.oid AND ca.attnum=k.ck
    WHERE f.contype='f' AND pn.nspname='public' AND p.relname=ANY($1)
    GROUP BY f.oid, p.relname, c.relname, cn.nspname`, [[...scopes.keys()]]);
  for (const { parent, child, schema, parentkeys, childkeys } of rows) {
    const join = parentkeys.map((key, index) => `p.${quote(key)} = r.${quote(childkeys[index])}`).join(" AND ");
    const childScope = schema === "public" ? scopes.get(child) ?? "FALSE" : "FALSE";
    const { rowCount } = await db.query(`
      SELECT 1 FROM ${quote(schema)}.${quote(child)} r
      JOIN (SELECT r.* FROM ${table(parent)} r WHERE ${scopes.get(parent)}) p ON ${join}
      WHERE (${childScope}) IS NOT TRUE LIMIT 1`, [store]);
    if (rowCount) throw new Error(`Out-of-scope reference: ${child} -> ${parent}`);
    if (schema === "public" && scopes.has(child)) {
      const outgoing = await db.query(`
        SELECT 1 FROM (SELECT r.* FROM ${table(child)} r WHERE ${childScope}) r
        JOIN (SELECT r.* FROM ${table(parent)} r WHERE (${scopes.get(parent)}) IS NOT TRUE) p ON ${join}
        LIMIT 1`, [store]);
      if (outgoing.rowCount) throw new Error(`Cross-scope reference: ${child} -> ${parent}`);
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const store = args.find(arg => arg.startsWith("--store="))?.slice(8);
  const confirm = args.find(arg => arg.startsWith("--confirm="))?.slice(10);
  const apply = args.includes("--apply");
  if (!store || !/^[a-zA-Z0-9_-]{1,128}$/.test(store) ||
      args.some(arg => !["--apply", "--dry-run"].includes(arg) && !/^--(?:store|confirm)=/.test(arg)) ||
      (apply && args.includes("--dry-run"))) throw new Error("Specify --store=<id> and either --dry-run or --apply --confirm=<token>");
  const connectionString = process.env.RESET_DATABASE_URL;
  if (!connectionString) throw new Error("RESET_DATABASE_URL is required; no fallback to the application database");
  const url = new URL(connectionString);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error("Invalid database URL");
  // Dry-run remains read-only. Full wipe is available only in the verified test harness.
  const testTarget = apply ? requireResetTestTarget(url, process.env) : undefined;

  const db = new Client({ connectionString, connectionTimeoutMillis: 10_000 });
  await db.connect();
  try {
    if (testTarget) {
      const { rows } = await db.query<{ database: string; host: string; port: number; directory: string }>(
        "SELECT current_database() AS database, host(inet_server_addr()) AS host, inet_server_port() AS port, current_setting('data_directory') AS directory",
      );
      verifyResetTestIdentity(testTarget, rows[0]);
    }
    await db.query(apply ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await db.query("SET LOCAL lock_timeout = '5s'");
    await db.query("SET LOCAL statement_timeout = '60s'");
    // Fail rather than count or delete a partial view when the operator role is subject to RLS.
    await db.query("SET LOCAL row_security = off");
    if (apply) {
      // Permit pg_dump reads but block writes until the verified backup and reset finish.
      const { rows } = await db.query<{ name: string }>(
        "SELECT tablename AS name FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
      );
      await db.query(`LOCK TABLE ${rows.map(row => table(row.name)).join(", ")} IN SHARE ROW EXCLUSIVE MODE`);
    }
    const owner = await db.query(
      'SELECT 1 FROM public."Store" s JOIN public."User" u ON u."storeId" = s.id WHERE s.id = $1 AND u.role = \'OWNER\' AND u.active AND u."emailVerified" LIMIT 1', [store],
    );
    if (!owner.rowCount) throw new Error("Store not found or active owner missing");
    const before = await counts(db, store);
    await rejectForeignReferences(db, store);
    const token = createHash("sha256").update(JSON.stringify([url.host, url.pathname, store, before])).digest("hex");
    if (!apply) {
      console.log(JSON.stringify({ mode: "dry-run", store, counts: before, confirm: token }));
      return;
    }
    if (confirm !== token) throw new Error("Confirmation mismatch; rerun dry-run");

    process.env.DIRECT_URL = connectionString;
    const backup = await createBackup("manual");
    await execute(process.execPath, ["--import", "tsx", "scripts/verify-backup-restore.ts", backup.id, "--check-migrations"]);
    for (const [name, scope] of order) {
      const deleted = await db.query(`DELETE FROM ${table(name)} r WHERE ${scope}`, [store]);
      if (deleted.rowCount !== before[name]) throw new Error(`Unexpected deletion count: ${name}`);
    }
    await db.query('UPDATE public."User" SET "authVersion" = "authVersion" + 1 WHERE "storeId" = $1', [store]);
    const after = await counts(db, store);
    if (Object.values(after).some(count => count !== 0)) throw new Error("Post-reset financial and commercial verification failed");
    await db.query("COMMIT");
    console.log(JSON.stringify({ mode: "applied", store, verifiedBackup: backup.id, deleted: before, remaining: after }));
  } finally {
    await db.end();
  }
}

main().catch(error => {
  console.error("Reset failed:", error instanceof Error ? error.message : "unknown failure");
  process.exitCode = 1;
});
