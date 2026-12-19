import "dotenv/config";
import { readFile } from "node:fs/promises";
import { Client } from "pg";

const connectionString = process.env.DIRECT_URL;
if (!connectionString) throw new Error("DIRECT_URL is required");

const db = new Client({ connectionString, connectionTimeoutMillis: 10_000 });
try {
  const sql = await readFile(new URL("./accounting-audit.sql", import.meta.url), "utf8");
  await db.connect();
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await db.query("SET LOCAL statement_timeout = '30s'");
  if (process.argv.includes("--details")) await db.query("SET LOCAL akilli.audit_details = 'on'");
  const result = await db.query(sql);
  console.log(JSON.stringify(result.rows[0].audit, null, 2));
} catch (error) {
  console.error("Accounting audit failed:", error.code ?? "AUDIT_ERROR");
  process.exitCode = 1;
} finally {
  await db.end();
}
