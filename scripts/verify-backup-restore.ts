import "dotenv/config";
import { randomBytes } from "node:crypto";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { Client } from "pg";
import { assertIsolatedPostgresIdentity, postgresIdentityQuery, type PostgresIdentity } from "./isolated-postgres-identity";
import { createRestoreSqlFilter } from "./restore-sql-filter";
import { capturePublicDataPlan, publicDataDigest } from "./postgres-data-proof";
import { backupDirectory, encryptionKey, openArchive, postgresEnvironment, verifyArchive, type BackupManifest } from "../src/lib/backup/archive";

const execute = promisify(execFile);
let stage = "archive";
const binary = (name: string) => process.env.POSTGRES_BIN_DIRECTORY
  ? path.join(process.env.POSTGRES_BIN_DIRECTORY, `${name}${process.platform === "win32" ? ".exe" : ""}`) : name;

async function control(args: string[]) {
  // On Windows a background postgres can retain execFile pipes after pg_ctl exits.
  // Detached stdio plus the exit event avoids waiting on those inherited handles.
  const child = spawn(binary("pg_ctl"), args, { windowsHide: true, stdio: "ignore" });
  await new Promise<void>((resolve, reject) => {
    child.once("error", () => reject(new Error("RESTORE_CLUSTER_CONTROL_FAILED")));
    child.once("exit", code => code === 0 ? resolve() : reject(new Error("RESTORE_CLUSTER_CONTROL_FAILED")));
  });
}

async function main() {
  const id = process.argv[2];
  if (!id || !/^[\dTZ-]+-[a-f0-9]{12}$/.test(id)) throw new Error("BACKUP_INVALID_ID");
  const directory = backupDirectory();
  const metadata = path.join(directory, `${id}.json`);
  const manifest = JSON.parse(await readFile(metadata, "utf8")) as BackupManifest;
  if (!manifest || manifest.id !== id) throw new Error("BACKUP_MANIFEST_ID_MISMATCH");
  const key = encryptionKey();
  // Authenticate the entire file before allowing any decrypted SQL into a database.
  await verifyArchive(directory, manifest, key);
  const temporary = await mkdtemp(path.join(os.tmpdir(), "ak-backup-restore-"));
  const cluster = path.join(temporary, "cluster");
  const passwordFile = path.join(temporary, "password");
  const password = randomBytes(32).toString("hex");
  let started = false;
  try {
    stage = "initialize-isolated-cluster";
    await mkdir(cluster);
    await writeFile(passwordFile, password, { mode: 0o600 });
    await execute(binary("initdb"), ["-D", cluster, "--username=backup_verify", "--auth=scram-sha-256", `--pwfile=${passwordFile}`, "--encoding=UTF8", "--locale=C"], { windowsHide: true });
    const port = await new Promise<number>((resolve, reject) => {
      const server = net.createServer(); server.on("error", reject);
      server.listen(0, "127.0.0.1", () => { const address = server.address();
        if (!address || typeof address === "string") { server.close(); reject(new Error("PORT_UNAVAILABLE")); return; }
        server.close(() => resolve(address.port));
      });
    });
    stage = "start-isolated-cluster";
    // The restore uses TCP only. Restricted CI hosts may prohibit Unix-domain sockets.
    const socketOption = process.platform === "win32" ? "" : " -c unix_socket_directories=";
    await control(["-D", cluster, "-l", path.join(temporary, "postgres.log"), "-o", `-h 127.0.0.1 -p ${port}${socketOption}`, "-w", "start"]);
    started = true;
    // Before spawning psql, prove that its loopback endpoint belongs to the freshly
    // initialized cluster, not a tunnel or another persistent database.
    stage = "verify-isolated-cluster-identity";
    const identityClient = new Client({ host: "127.0.0.1", port, user: "backup_verify", password,
      database: "postgres", ssl: false, connectionTimeoutMillis: 10_000 });
    await identityClient.connect();
    try {
      const { rows } = await identityClient.query<PostgresIdentity>(postgresIdentityQuery);
      assertIsolatedPostgresIdentity({ database: "postgres", host: "127.0.0.1", port, directory: cluster }, rows[0]);
    } finally { await identityClient.end(); }
    stage = "restore-public-schema";
    const env = postgresEnvironment(`postgresql://backup_verify:${password}@127.0.0.1:${port}/postgres?sslmode=disable`);
    const restore = spawn(binary("pg_restore"), ["--file=-", "--schema=public", "--no-owner", "--no-privileges"], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    const psql = spawn(binary("psql"), ["-X", "--set=ON_ERROR_STOP=1", "--set=VERBOSITY=sqlstate", "--quiet"], { env, windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });
    const wait = (child: ChildProcess) => new Promise<void>((resolve, reject) => {
      child.once("error", () => reject(new Error("RESTORE_TOOL_FAILED")));
      child.once("close", code => code === 0 ? resolve() : reject(new Error("RESTORE_TOOL_FAILED")));
    });
    restore.stderr.resume();
    psql.stderr?.on("data", chunk => {
      const state = chunk.toString().match(/ERROR:\s+([A-Z0-9]{5})\b/);
      if (state) console.error(`RESTORE_SQLSTATE_${state[1]}`);
    });
    const filter = createRestoreSqlFilter();
    await Promise.all([wait(restore), wait(psql),
      openArchive(path.join(directory, `${id}.akbackup`), key, restore.stdin),
      pipeline(restore.stdout, filter, psql.stdin!)]);
    const result = await execute(binary("psql"), ["-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'"], { env, windowsHide: true });
    const tables = Number(result.stdout.trim());
    if (!Number.isInteger(tables) || tables < 1) throw new Error("RESTORE_NO_PUBLIC_TABLES");
    if (process.argv.includes("--check-migrations")) {
      stage = "isolated-migration-preservation";
      const client = new Client({ host: "127.0.0.1", port, user: "backup_verify", password, database: "postgres", ssl: false });
      await client.connect();
      try {
        const existing = await capturePublicDataPlan(client);
        const before = await publicDataDigest(client, existing);
        const connection = `postgresql://backup_verify:${password}@127.0.0.1:${port}/postgres?sslmode=disable`;
        const cli = path.resolve("node_modules/prisma/build/index.js");
        await execute(process.execPath, [cli, "migrate", "deploy"], { env: { ...process.env, DIRECT_URL: connection, DATABASE_URL: connection }, windowsHide: true });
        if (await publicDataDigest(client, existing) !== before) throw new Error("MIGRATION_EXISTING_DATA_CHANGED");
        await writeFile(path.join(directory, `${id}.migration-check.json`), JSON.stringify({ verifiedAt: new Date().toISOString(), preservedTables: existing.length, existingRowsUnchanged: true, restoredDataSha256: before }, null, 2), { mode: 0o600 });
        console.log(JSON.stringify({ isolatedMigrationsVerified: true, preservedTables: existing.length, existingRowsUnchanged: true }));
      } finally { await client.end(); }
    }
    manifest.restoreVerifiedAt = new Date().toISOString();
    await writeFile(`${metadata}.partial`, JSON.stringify(manifest, null, 2), { mode: 0o600 });
    await renameMetadata(`${metadata}.partial`, metadata);
    console.log(JSON.stringify({ id, restoredPublicTables: tables, isolatedRestoreVerifiedAt: manifest.restoreVerifiedAt, scope: "public schema only" }));
  } finally {
    if (started) await control(["-D", cluster, "-m", "fast", "-w", "stop"]);
    const resolved = path.resolve(temporary);
    if (!resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) || !path.basename(resolved).startsWith("ak-backup-restore-")) throw new Error("RESTORE_CLEANUP_PATH_REJECTED");
    await rm(resolved, { recursive: true, force: true });
  }
}

async function renameMetadata(from: string, to: string) {
  const { rename } = await import("node:fs/promises");
  await rename(from, to);
}

main().catch(() => {
  console.error(`İzole geri yükleme doğrulanamadı (${stage}). Canlı veritabanına yazılmadı; yedek korunuyor.`);
  process.exitCode = 1;
});
