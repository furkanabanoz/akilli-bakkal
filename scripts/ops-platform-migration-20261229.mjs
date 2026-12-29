import { Client } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
const branch = "ops/platform-migration-20261229";
const project = "jpoloqivyyqdvqlktfhs";
const pending = ["20261225000000_assistant_draft_consumption","20261226000000_fix_smart_recommendation_state_contract","20261229030000_saas_foundation","20261229031000_saas_admin_billing_safety"];
const hash = (s) => createHash("sha256").update(s).digest("hex");
function requireCondition(condition, error) { if (!condition) throw new Error(error); }
function target(value) {
  try {
    const u = new URL(value);
    return ["postgres:", "postgresql:"].includes(u.protocol) && u.pathname === "/postgres" &&
      (u.hostname === ("db." + project + ".supabase.co") ||
       (u.hostname.endsWith(".pooler.supabase.com") && decodeURIComponent(u.username) === "postgres." + project));
  } catch { return false; }
}
async function inspect(connection) {
  const db = new Client({ connectionString: connection, connectionTimeoutMillis: 10000 });
  await db.connect();
  try {
    const { rows } = await db.query('SELECT migration_name, checksum, finished_at, rolled_back_at FROM public."_prisma_migrations" ORDER BY migration_name');
    requireCondition(rows.every(r => r.finished_at && !r.rolled_back_at), "UNFINISHED_HISTORY");
    const dirs = readdirSync("prisma/migrations", {withFileTypes:true}).filter(f => f.isDirectory()).map(f => f.name).sort();
    for (const r of rows) {
      requireCondition(dirs.includes(r.migration_name), "UNEXPECTED_APPLIED_MIGRATION");
      const data = readFileSync("prisma/migrations/" + r.migration_name + "/migration.sql","utf8");
      const lf = data.replace(/\r\n/g,"\n");
      requireCondition([hash(data),hash(lf),hash(lf.replace(/\n/g,"\r\n"))].includes(r.checksum),"CHECKSUM_MISMATCH");
    }
    const missing = dirs.filter(d => !rows.some(r => r.migration_name === d));
    return { count: rows.length, missing };
  } finally { await db.end(); }
}
function prisma(...args) {
  // Prisma stdout/stderr may contain connection details; report only exit status.
  const result = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", ...args], {stdio:"ignore", env:process.env});
  requireCondition(result.status === 0, "PRISMA_" + args.join("_").toUpperCase() + "_FAILED");
}
async function main() {
  requireCondition(process.env.VERCEL_ENV==="preview" && process.env.VERCEL_GIT_COMMIT_REF===branch && process.env.VERCEL_GIT_REPO_OWNER==="furkanabanoz" && process.env.VERCEL_GIT_REPO_SLUG==="akilli-bakkal","VERCEL_CONTEXT_REJECTED");
  requireCondition(target(process.env.DIRECT_URL) && target(process.env.DATABASE_URL),"DATABASE_TARGET_REJECTED");
  // Supabase documents session pooling on 5432 for IPv4 migration environments.
  // Only derive it from the already configured, verified same-project pooler URL.
  const session = new URL(process.env.DATABASE_URL);
  requireCondition(session.hostname.endsWith(".pooler.supabase.com") && decodeURIComponent(session.username) === "postgres." + project, "SESSION_POOLER_TARGET_REJECTED");
  session.port = "5432";
  session.searchParams.delete("pgbouncer");
  const direct = session.toString();
  requireCondition(target(direct), "SESSION_POOLER_TARGET_REJECTED");
  process.env.DIRECT_URL = direct;
  const before = await inspect(direct);
  if (before.count === 59 && before.missing.length === 0) {
    prisma("migrate","status"); console.log("PLATFORM_MIGRATION_ALREADY_COMPLETE"); return;
  }
  requireCondition(before.count===55 && JSON.stringify(before.missing)===JSON.stringify(pending),"BASELINE_MISMATCH");
  console.log("PLATFORM_MIGRATION_VERIFIED_TARGET_AND_BASELINE_55");
  prisma("migrate","deploy");
  const after = await inspect(direct);
  requireCondition(after.count===59 && after.missing.length===0,"FINAL_HISTORY_MISMATCH");
  prisma("migrate","status");
  console.log("PLATFORM_MIGRATION_VERIFIED_59");
}
main().catch(e=>{ console.error("PLATFORM_MIGRATION_STOPPED", e instanceof Error && /^[A-Z0-9_]+$/.test(e.message) ? e.message : "OPERATION_FAILED"); console.error("PLATFORM_MIGRATION_DIAGNOSTIC", typeof e?.code === "string" && /^[A-Z0-9_]+$/.test(e.code) ? e.code : "NO_CODE"); process.exitCode=1; });
