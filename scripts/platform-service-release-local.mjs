import { readFileSync, createReadStream, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { parse } from "dotenv";
import { Client } from "pg";
import { spawnSync } from "node:child_process";
import { inspectPlatformReleaseHistory } from "./platform-release-history.mjs";

const project = "jpoloqivyyqdvqlktfhs";
function target(value) {
  const u = new URL(value);
  if (!["postgres:", "postgresql:"].includes(u.protocol) || u.pathname !== "/postgres" ||
      !(u.hostname === "db." + project + ".supabase.co" ||
        (u.hostname.endsWith(".pooler.supabase.com") && decodeURIComponent(u.username) === "postgres." + project))) {
    throw new Error("WRONG_TARGET");
  }
  return value;
}
async function inspect(connection) {
  const client = new Client({ connectionString: connection, connectionTimeoutMillis: 10000 });
  await client.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const history = await inspectPlatformReleaseHistory(client);
    const { rows } = await client.query(`SELECT count(*)::int AS admins FROM public."SaasPlatformAdmin" WHERE active=true AND "identityIssuer"='LOCAL_PLATFORM_V1' AND "identitySubject"='furkanabanoz'`);
    if (rows[0].admins !== 1) throw new Error("ADMIN_NOT_VERIFIED");
    const schema = await client.query(`SELECT count(*)::int AS tables, count(*) FILTER (WHERE c.relrowsecurity)::int AS rls FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid WHERE n.nspname='public' AND c.relkind='r' AND c.relname IN ('SaasSupportTicket','SaasSupportMessage','SaasAnnouncement')`);
    const expected = history.applied === 60 ? 3 : 0;
    if (schema.rows[0].tables !== expected || schema.rows[0].rls !== expected) throw new Error("SERVICE_SCHEMA_MISMATCH");
    await client.query("COMMIT");
    return history;
  } finally { await client.end(); }
}
async function verifyFreshBackup(id) {
  if (!id || !/^[\dTZ-]+-[a-f0-9]{12}$/.test(id) || !process.env.BACKUP_DIRECTORY) throw new Error("BACKUP_ID_REQUIRED");
  const dir = process.env.BACKUP_DIRECTORY;
  const manifest = JSON.parse(readFileSync(join(dir, id + ".json"), "utf8"));
  const rehearsal = JSON.parse(readFileSync(join(dir, id + ".migration-check.json"), "utf8"));
  const now = Date.now();
  const fresh = value => { const time = Date.parse(value); return Number.isFinite(time) && time <= now && now - time <= 30 * 60 * 1000; };
  if (manifest.id !== id || !fresh(manifest.restoreVerifiedAt) || !fresh(rehearsal.verifiedAt) || rehearsal.existingRowsUnchanged !== true || !Number.isInteger(rehearsal.preservedTables) || rehearsal.preservedTables < 1) throw new Error("BACKUP_REHEARSAL_NOT_FRESH");
  const archive = join(dir, id + ".akbackup");
  if (statSync(archive).size !== manifest.bytes) throw new Error("BACKUP_SIZE_MISMATCH");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  if (hash.digest("hex") !== manifest.sha256) throw new Error("BACKUP_CHECKSUM_MISMATCH");
}
async function main() {
  const privateEnv = parse(readFileSync(process.env.DOTENV_CONFIG_PATH));
  const direct = target(privateEnv.DIRECT_URL), pooled = target(privateEnv.DATABASE_URL);
  const history = await inspect(direct);
  if (process.argv[2] === "verify") {
    process.stdout.write(JSON.stringify(history));
    return;
  }
  if (process.argv[2] !== "apply" || process.env.SAAS_SERVICE_RELEASE_CONFIRM !== "approved-service-desk-60") throw new Error("WRONG_OPERATION");
  if (history.applied === 59) {
    await verifyFreshBackup(process.argv[3]);
    // The local wrapper runs backup + isolated migration rehearsal first.
    const result = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
      env: { ...process.env, DIRECT_URL: direct, DATABASE_URL: pooled }, stdio: "ignore",
    });
    if (result.status !== 0) throw new Error("PRISMA_DEPLOY_FAILED");
  }
  const after = await inspect(direct);
  if (after.applied !== 60 || after.pending.length) throw new Error("FINAL_HISTORY_MISMATCH");
  process.stdout.write(JSON.stringify({ migrationVerified: true, applied: 60, serviceTables: 3 }));
}
main().catch(error => {
  const code = error instanceof Error && /^[A-Z0-9_]+$/.test(error.message) ? error.message : "OPERATION_FAILED";
  console.error("SERVICE_DESK_RELEASE_STOPPED " + code);
  process.exitCode = 1;
});
