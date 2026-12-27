import "dotenv/config";
import { randomBytes } from "node:crypto";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { Client } from "pg";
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
    // Use the private temporary socket directory on Unix; a CI runner may not
    // be allowed to create a socket in the system PostgreSQL directory.
    const socketOption = process.platform === "win32" ? "" : ` -k "${temporary}"`;
    await control(["-D", cluster, "-l", path.join(temporary, "postgres.log"), "-o", `-h 127.0.0.1 -p ${port}${socketOption}`, "-w", "start"]);
    started = true;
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
    let tail = "";
    // Managed-cloud column metadata is not understood by stock PostgreSQL. No business SQL is removed.
    const filter = new Transform({ transform(chunk, _encoding, done) {
      const lines = (tail + chunk.toString()).split("\n"); tail = lines.pop() || "";
      done(null, lines.filter(line => !/^ALTER TABLE ONLY public\.\S+ ALTER COLUMN \S+ SET \(pg_attver=\d+\);\r?$/.test(line)).join("\n") + "\n");
    }, flush(done) { done(null, tail); } });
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
        const existing = (await client.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename")).rows;
        const columns = (await client.query<{ table_name: string; column_name: string; data_type: string }>("SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position")).rows;
        const snapshot = async () => {
          const rows = [];
          for (const { tablename } of existing) {
            const quoted = '"' + tablename.replaceAll('"', '""') + '"';
            // Compare all original columns, not newly added NULL/default columns. Numeric
            // trim_scale canonicalizes insignificant zeros without converting through float.
            const projection = columns.filter(column => column.table_name === tablename).map(column => {
              const name = '"' + column.column_name.replaceAll('"', '""') + '"';
              return column.data_type === "numeric" ? `trim_scale(${name}) AS ${name}` : name;
            }).join(", ");
            const value = await client.query(`SELECT count(*)::text AS count, md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' ORDER BY md5(to_jsonb(t)::text)), '')) AS hash FROM (SELECT ${projection} FROM public.${quoted}) t`);
            rows.push({ table: tablename, ...value.rows[0] });
          }
          return JSON.stringify(rows);
        };
        const before = await snapshot();
        const connection = `postgresql://backup_verify:${password}@127.0.0.1:${port}/postgres?sslmode=disable`;
        const cli = path.resolve("node_modules/prisma/build/index.js");
        await execute(process.execPath, [cli, "migrate", "deploy"], { env: { ...process.env, DIRECT_URL: connection, DATABASE_URL: connection }, windowsHide: true });
        if (await snapshot() !== before) throw new Error("MIGRATION_EXISTING_DATA_CHANGED");
        await writeFile(path.join(directory, `${id}.migration-check.json`), JSON.stringify({ verifiedAt: new Date().toISOString(), preservedTables: existing.length, existingRowsUnchanged: true }, null, 2), { mode: 0o600 });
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
