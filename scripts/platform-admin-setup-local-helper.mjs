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
  if (process.argv[2] === "provision" || process.argv[2] === "rotate") {
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("PRIVATE_TERMINAL_REQUIRED");
    const op = process.argv[2] === "rotate" ? "rotate" : "create";
    if (op === "rotate" && (process.env.SAAS_PLATFORM_ADMIN_SUBJECT !== "furkanabanoz" || process.env.SAAS_PLATFORM_PROVISION_CONFIRM !== "rotate:furkanabanoz")) throw new Error("WRONG_ROTATION_SUBJECT");
    const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/provision-saas-admin.ts", op], {
      env: { ...process.env, SAAS_PLATFORM_PROVISION_DATABASE_URL: connectionString },
      stdio: "inherit"
    });
    if (result.status !== 0) throw new Error("PROVISION_FAILED");
  } else if (process.argv[2] === "verify" || process.argv[2] === "verify-rotate") {
    const db = new Client({ connectionString, connectionTimeoutMillis: 10000 });
    try {
      await db.connect();
      const { rows } = await db.query(`SELECT (SELECT count(*)::int FROM public."SaasPlatformAdmin") AS admins, (SELECT count(*)::int FROM public."SaasPlatformAdmin" WHERE "identitySubject" = 'furkanabanoz' AND "identityIssuer" = 'LOCAL_PLATFORM_V1' AND active) AS matching, (SELECT count(*)::int FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS migrations`);
      if (rows[0].migrations !== 59 || (process.argv[2] === "verify" ? rows[0].admins !== 0 : rows[0].admins !== 1 || rows[0].matching !== 1)) throw new Error("WRONG_BASELINE");
      process.stdout.write("READY");
    } finally { await db.end(); }
  } else throw new Error("WRONG_OPERATION");
}
main().catch(() => { process.exitCode = 1; });
