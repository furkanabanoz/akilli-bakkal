import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";

const server = createServer().listen(0, "127.0.0.1");
await once(server, "listening");
const port = server.address().port;
server.close();
const dir = mkdtempSync(join(tmpdir(), "ak-procurement-"));
mkdirSync(".next", { recursive: true });
const app = mkdtempSync(join(process.cwd(), ".next", "procurement-"));
const data = join(dir, "cluster");
const key = randomBytes(32).toString("hex");
const name = "akilli_bakkal_acceptance_test_" + randomBytes(6).toString("hex");
const url = "postgresql://tester:" + key + "@127.0.0.1:" + port + "/" + name;
const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url, PGPASSWORD: key, PROCUREMENT_TEST_APP: app,
  BACKUP_DIRECTORY: join(dir, "backups"), BACKUP_MIRROR_DIRECTORY: "", RESET_DATABASE_URL: "", AKILLI_BAKKAL_RESET_TEST_DATA_DIRECTORY: "",
  PLAYWRIGHT_BASE_URL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3100", AUTH_SECRET: randomBytes(32).toString("hex") };
// A caller's libpq configuration must not redirect createdb or psql away from the test cluster.
for (const key of Object.keys(env)) {
  if (["PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE"].includes(key.toUpperCase())) delete env[key];
}
function run(bin, args, stdio = "inherit") {
  const result = spawnSync(bin, args, { stdio, env, windowsHide: true });
  if (result.status !== 0) throw result.error ?? new Error(bin + " failed");
}
const isWindows = process.platform === "win32";
const pg = bin => {
  const executable = bin + (isWindows ? ".exe" : "");
  const directory = process.env.PG_BIN ?? (isWindows ? "C:/Program Files/PostgreSQL/18/bin" : "");
  return directory ? join(directory, executable) : executable;
};
let started = false;
try {
  for (const file of ["src", "public", "package.json", "tsconfig.json", "next.config.ts"])
    cpSync(file, join(app, file), { recursive: true, filter: path => !path.includes(".bak") });
  const file = join(dir, "password");
  writeFileSync(file, key, { mode: 0o600 });
  run(pg("initdb"), ["-D", data, "-U", "tester", "--auth=scram-sha-256", "--pwfile=" + file, "--locale=C", "--encoding=UTF8"]);
  const log = join(dir, "pg.log");
  const serverOptions = "-h 127.0.0.1 -p " + port + (isWindows ? "" : " -k " + dir);
  try {
    run(pg("pg_ctl"), ["-D", data, "-l", log, "-o", serverOptions, "-w", "start"]);
  } catch (error) {
    try { console.error(readFileSync(log, "utf8")); } catch { /* log may not exist */ }
    throw error;
  }
  started = true;
  run(pg("createdb"), ["-h", "127.0.0.1", "-p", String(port), "-U", "tester", name]);
  const identity = spawnSync(pg("psql"), [
    "-XAt", "-h", "127.0.0.1", "-p", String(port), "-U", "tester", "-d", name,
    "-c", "SELECT current_database(), inet_server_addr(), inet_server_port(), current_setting('data_directory')",
  ], { env, windowsHide: true, encoding: "utf8" });
  const [database, host, listeningPort, directory] = (identity.stdout ?? "").trim().split("|");
  if (identity.status !== 0 || database !== name || host !== "127.0.0.1" ||
      listeningPort !== String(port) || !directory || resolve(directory) !== resolve(data)) {
    throw new Error("Temporary database identity could not be verified; refusing to run migrations or tests.");
  }
  console.log("Verified temporary PostgreSQL cluster on loopback before migration.");
  const migrationCompatibility = process.argv.includes("--migration-compatibility");
  if (!migrationCompatibility) run(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"]);
  if (process.argv.includes("--build")) {
    run(process.execPath, ["node_modules/next/dist/bin/next", "build", app]);
  } else if (process.argv.includes("--performance") || process.argv.includes("--performance-browser")) {
    run(pg("psql"), ["-h", "127.0.0.1", "-p", String(port), "-U", "tester", "-d", name,
      "-v", "ON_ERROR_STOP=1", "-f", "scripts/performance-fixture.sql"]);
    if (process.argv.includes("--performance-browser")) {
      env.PERFORMANCE_BROWSER = "1";
      run(process.execPath, ["node_modules/next/dist/bin/next", "build", app]);
      run(process.execPath, ["node_modules/@playwright/test/cli.js", "test",
        "tests/e2e/performance-browser.spec.ts", "--output=test-results/v1-performance"]);
    } else {
      run(process.execPath, ["scripts/performance-measure.mjs"]);
    }
  } else if (process.argv.includes("--backup-restore")) {
    env.DIRECT_URL = url + "?sslmode=disable";
    env.BACKUP_DIRECTORY = join(dir, "backups");
    env.BACKUP_MIRROR_DIRECTORY = "";
    env.BACKUP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    env.POSTGRES_BIN_DIRECTORY = dirname(pg("pg_dump"));
    run(pg("psql"), ["-h", "127.0.0.1", "-p", String(port), "-U", "tester", "-d", name,
      "-v", "ON_ERROR_STOP=1", "-c",
      `INSERT INTO "Store" (id, name, "updatedAt") VALUES ('restore-fixture', 'Restore fixture', NOW())`]);
    run("powershell.exe", ["-NoProfile", "-File", "scripts/backup-windows.ps1", "-Kind", "daily", "-RestoreAfterBackup", "-CheckMigrations"]);
    const manifest = readdirSync(env.BACKUP_DIRECTORY).find((file) => file.endsWith(".migration-check.json"));
    if (!manifest) throw new Error("Missing backup manifest");
    const backupId = manifest.slice(0, -".migration-check.json".length);
    const verified = JSON.parse(readFileSync(join(env.BACKUP_DIRECTORY, backupId + ".json"), "utf8"));
    const historicalIds = [40, 45].map(days => {
      const createdAt = new Date(Date.now() - days * 86_400_000).toISOString();
      const id = createdAt.replace(/[:.]/g, "-") + "-" + randomBytes(6).toString("hex");
      copyFileSync(join(env.BACKUP_DIRECTORY, backupId + ".akbackup"), join(env.BACKUP_DIRECTORY, id + ".akbackup"));
      writeFileSync(join(env.BACKUP_DIRECTORY, id + ".json"), JSON.stringify({ ...verified, id, createdAt }));
      return id;
    });
    env.BACKUP_RETENTION_DAYS = "30";
    const retention = ["--import", "tsx", "scripts/backup-retention.ts"];
    run(process.execPath, retention);
    const files = () => readdirSync(env.BACKUP_DIRECTORY);
    if (!files().includes(historicalIds[1] + ".akbackup")) throw new Error("Retention preview removed a backup");
    run(process.execPath, [...retention, "--apply"]);
    for (const id of [backupId, historicalIds[0]]) {
      if (!files().includes(id + ".akbackup") || !files().includes(id + ".json")) throw new Error("Retention removed a protected backup");
    }
    if (files().some(file => file.startsWith(historicalIds[1]))) throw new Error("Retention did not remove the expired archive");
    console.log("Isolated 30-day retention verified (preview and apply).");
  } else if (migrationCompatibility || process.argv.includes("--integration") || process.argv.includes("--reset-integration")) {
    env.AKILLI_BAKKAL_TEST_RUN = "1";
    env.AKILLI_BAKKAL_TEST_SERVER = name;
    if (process.argv.includes("--reset-integration")) {
      env.RESET_DATABASE_URL = url + "?sslmode=disable";
      env.AKILLI_BAKKAL_RESET_TEST_DATA_DIRECTORY = directory;
      env.BACKUP_DIRECTORY = join(dir, "backups");
      env.BACKUP_MIRROR_DIRECTORY = "";
      env.BACKUP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
      env.POSTGRES_BIN_DIRECTORY = dirname(pg("pg_dump"));
    } else {
      env.RESET_DATABASE_URL = "";
    }
    const patternArgument = process.argv.find(argument => argument.startsWith("--testNamePattern="));
    run(process.execPath, ["node_modules/vitest/vitest.mjs", "run",
      migrationCompatibility ? "--testNamePattern=migration.*compatibility" : patternArgument ?? "--testNamePattern=PostgreSQL"]);
  } else {
    const playwrightArgs = process.argv.slice(2);
    run(process.execPath, [
      "node_modules/@playwright/test/cli.js",
      "test",
      ...(playwrightArgs.length ? playwrightArgs : ["tests/e2e/procurement.spec.ts"]),
    ]);
  }
} finally {
  if (started) run(pg("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], "ignore");
  rmSync(dir, { recursive: true, force: true });
  rmSync(app, { recursive: true, force: true });
}
