import { readFileSync } from "node:fs";
import { parse } from "dotenv";
import { Client } from "pg";
import { spawnSync } from "node:child_process";
const ref = "jpoloqivyyqdvqlktfhs";
function verifiedConnection() {
  const value = parse(readFileSync(process.env.DOTENV_CONFIG_PATH)).DIRECT_URL;
  const u = new URL(value);
  if (!["postgres:", "postgresql:"].includes(u.protocol) || u.pathname !== "/postgres" ||
      !(u.hostname === "db." + ref + ".supabase.co" ||
        (u.hostname.endsWith(".pooler.supabase.com") && decodeURIComponent(u.username) === "postgres." + ref))) {
    throw new Error("WRONG_TARGET");
  }
  return value;
}
async function main() {
  const connectionString = verifiedConnection();
  if (process.argv[2] === "provision") {
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("PRIVATE_TERMINAL_REQUIRED");
    const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/provision-saas-admin.ts", "create"], {
      env: { ...process.env, SAAS_PLATFORM_PROVISION_DATABASE_URL: connectionString },
      stdio: "inherit"
    });
    if (result.status !== 0) throw new Error("PROVISION_FAILED");
  } else if (process.argv[2] === "verify") {
    const db = new Client({ connectionString, connectionTimeoutMillis: 10000 });
    try {
      await db.connect();
      const { rows } = await db.query('SELECT (SELECT count(*)::int FROM public."SaasPlatformAdmin") AS admins, (SELECT count(*)::int FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS migrations');
      if (rows[0].admins !== 0 || rows[0].migrations !== 59) throw new Error("WRONG_BASELINE");
      process.stdout.write("READY");
    } finally { await db.end(); }
  } else throw new Error("WRONG_OPERATION");
}
main().catch(() => { process.exitCode = 1; });
