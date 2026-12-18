import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, open, readFile, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";

const MAGIC = Buffer.from("AKBKP001");
const HEADER_SIZE = MAGIC.length + 12;
export type BackupKind = "manual" | "daily" | "weekly" | "monthly";
export type BackupManifest = {
  version: 1; id: string; createdAt: string; kind: BackupKind;
  bytes: number; sha256: string; plaintextSha256: string;
  encryption: "AES-256-GCM"; archiveVerifiedAt: string; restoreVerifiedAt?: string;
};

export function encryptionKey(value = process.env.BACKUP_ENCRYPTION_KEY): Buffer {
  if (!value || !/^[A-Za-z0-9+/]{43}=$/.test(value)) throw new Error("BACKUP_KEY_REQUIRED");
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) throw new Error("BACKUP_KEY_REQUIRED");
  return key;
}

export function backupDirectory(value = process.env.BACKUP_DIRECTORY): string {
  const directory = path.resolve(value || path.join(process.cwd(), "backups", "encrypted"));
  const relative = path.relative(path.join(process.cwd(), "public"), directory);
  if (!relative || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
    throw new Error("BACKUP_PUBLIC_DIRECTORY_FORBIDDEN");
  }
  return directory;
}

function checksum() {
  const hash = createHash("sha256");
  return { hash, stream: new Transform({ transform(chunk, _encoding, done) {
    hash.update(chunk); done(null, chunk);
  } }) };
}

export async function sealArchive(input: NodeJS.ReadableStream, file: string, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plain = checksum();
  const output = createWriteStream(file, { flags: "wx", mode: 0o600 });
  output.write(Buffer.concat([MAGIC, iv]));
  await pipeline(input, plain.stream, cipher, output);
  await writeFile(file, cipher.getAuthTag(), { flag: "a", mode: 0o600 });
  return plain.hash.digest("hex");
}

export async function openArchive(file: string, key: Buffer, output: NodeJS.WritableStream) {
  const size = (await stat(file)).size;
  if (size <= HEADER_SIZE + 16) throw new Error("BACKUP_INVALID_ARCHIVE");
  const handle = await open(file, "r");
  const header = Buffer.alloc(HEADER_SIZE);
  const tag = Buffer.alloc(16);
  try { await handle.read(header, 0, HEADER_SIZE, 0); await handle.read(tag, 0, 16, size - 16); }
  finally { await handle.close(); }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("BACKUP_INVALID_ARCHIVE");
  const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(MAGIC.length));
  decipher.setAuthTag(tag);
  const plain = checksum();
  await pipeline(createReadStream(file, { start: HEADER_SIZE, end: size - 17 }), decipher, plain.stream, output);
  return plain.hash.digest("hex");
}

export async function fileSha256(file: string) {
  const result = checksum();
  await pipeline(createReadStream(file), result.stream, new Writable({ write(_chunk, _enc, done) { done(); } }));
  return result.hash.digest("hex");
}

function executable(name: string) {
  return process.env.POSTGRES_BIN_DIRECTORY
    ? path.join(process.env.POSTGRES_BIN_DIRECTORY, `${name}${process.platform === "win32" ? ".exe" : ""}`)
    : name;
}

export function postgresEnvironment(connection: string): NodeJS.ProcessEnv {
  const url = new URL(connection);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error("BACKUP_DATABASE_URL_INVALID");
  return { ...process.env, PGHOST: url.hostname, PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGCONNECT_TIMEOUT: "20",
    PGSSLMODE: url.searchParams.get("sslmode") || "require", PGAPPNAME: "akilli-bakkal-backup" };
}

function run(name: string, args: string[], env = process.env) {
  const child = spawn(executable(name), args, { env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  child.stderr.resume(); // Never log libpq stderr: it can contain sensitive connection/SQL details.
  const completed = new Promise<void>((resolve, reject) => {
    child.once("error", () => reject(new Error("BACKUP_POSTGRES_TOOL_UNAVAILABLE")));
    child.once("close", code => code === 0 ? resolve() : reject(new Error("BACKUP_POSTGRES_TOOL_FAILED")));
  });
  void completed.catch(() => undefined);
  return { child, completed };
}

export async function verifyArchive(directory: string, manifest: BackupManifest, key: Buffer) {
  if (!/^[\dTZ-]+-[a-f0-9]{12}$/.test(manifest.id)) throw new Error("BACKUP_INVALID_ID");
  const file = path.join(directory, `${manifest.id}.akbackup`);
  if (await fileSha256(file) !== manifest.sha256) throw new Error("BACKUP_CHECKSUM_MISMATCH");
  const restore = run("pg_restore", ["--file=-"]);
  restore.child.stdout.resume();
  // Archive inspection only: this command never receives a database target.
  const [plainHash] = await Promise.all([openArchive(file, key, restore.child.stdin), restore.completed]);
  if (plainHash !== manifest.plaintextSha256) throw new Error("BACKUP_CHECKSUM_MISMATCH");
}

export async function createBackup(kind: BackupKind = "manual") {
  const directory = backupDirectory();
  const key = encryptionKey();
  const connection = process.env.DIRECT_URL;
  if (!connection) throw new Error("BACKUP_DATABASE_URL_REQUIRED");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  // Resolve junctions/symlinks too; a private-looking path must not point into public.
  backupDirectory(await realpath(directory));
  const lock = path.join(directory, ".running");
  try { await mkdir(lock); } catch { throw new Error("BACKUP_ALREADY_RUNNING_OR_LOCKED"); }
  const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(6).toString("hex")}`;
  const temporary = path.join(directory, `${id}.partial`);
  const file = path.join(directory, `${id}.akbackup`);
  try {
    const dump = run("pg_dump", ["--format=custom", "--no-owner", "--no-privileges"], postgresEnvironment(connection));
    dump.child.stdin.end();
    const [plaintextSha256] = await Promise.all([sealArchive(dump.child.stdout, temporary, key), dump.completed]);
    await rename(temporary, file);
    const manifest: BackupManifest = { version: 1, id, createdAt: new Date().toISOString(), kind,
      bytes: (await stat(file)).size, sha256: await fileSha256(file), plaintextSha256,
      encryption: "AES-256-GCM", archiveVerifiedAt: new Date().toISOString() };
    await verifyArchive(directory, manifest, key);
    await writeFile(path.join(directory, `${id}.json`), JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600 });
    if (process.env.BACKUP_MIRROR_DIRECTORY) {
      const mirror = backupDirectory(process.env.BACKUP_MIRROR_DIRECTORY);
      if (mirror === directory) throw new Error("BACKUP_MIRROR_MUST_DIFFER");
      await mkdir(mirror, { recursive: true, mode: 0o700 });
      backupDirectory(await realpath(mirror));
      const destination = path.join(mirror, `${id}.akbackup`);
      await copyFile(file, `${destination}.partial`);
      if (await fileSha256(`${destination}.partial`) !== manifest.sha256) throw new Error("BACKUP_MIRROR_CHECKSUM_MISMATCH");
      await rename(`${destination}.partial`, destination);
      await writeFile(path.join(mirror, `${id}.json`), JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600 });
    }
    return manifest;
  } catch (error) {
    await writeFile(path.join(directory, `${id}.failure.json`), JSON.stringify({ createdAt: new Date().toISOString(), kind,
      code: error instanceof Error && /^BACKUP_[A-Z_]+$/.test(error.message) ? error.message : "BACKUP_FAILED" }), { mode: 0o600 });
    throw new Error("BACKUP_FAILED_SEE_PRIVATE_HISTORY");
  } finally {
    await rm(temporary, { force: true });
    await rm(lock, { recursive: true, force: true });
  }
}

export async function backupHistory(limit = 30) {
  const directory = backupDirectory();
  let names: string[];
  try { names = await readdir(directory); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
  const entries: BackupManifest[] = [];
  for (const name of names.filter(name => /^[\dTZ-]+-[a-f0-9]{12}\.json$/.test(name)).sort().reverse().slice(0, limit)) {
    try { entries.push(JSON.parse(await readFile(path.join(directory, name), "utf8")) as BackupManifest); }
    catch { /* An incomplete metadata file must not crash the owner status page. */ }
  }
  return entries;
}

export async function backupFailures() {
  const directory = backupDirectory();
  try {
    const names = (await readdir(directory)).filter(name => /^[\dTZ-]+-[a-f0-9]{12}\.failure\.json$/.test(name)).sort().reverse().slice(0, 10);
    return await Promise.all(names.map(async name => {
      const entry = JSON.parse(await readFile(path.join(directory, name), "utf8"));
      return { createdAt: String(entry.createdAt), code: /^BACKUP_[A-Z_]+$/.test(entry.code) ? String(entry.code) : "BACKUP_FAILED" };
    }));
  } catch { return []; }
}
