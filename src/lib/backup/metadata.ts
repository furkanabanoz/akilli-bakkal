import { readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";

export type BackupKind = "manual" | "daily" | "weekly" | "monthly";
export type BackupManifest = {
  version: 1; id: string; createdAt: string; kind: BackupKind;
  bytes: number; sha256: string; plaintextSha256: string;
  encryption: "AES-256-GCM"; archiveVerifiedAt: string; restoreVerifiedAt?: string;
};

export function backupDirectory(value = process.env.BACKUP_DIRECTORY): string {
  const directory = path.resolve(/* turbopackIgnore: true */ value || path.join(process.cwd(), "backups", "encrypted"));
  const relative = path.relative(path.join(process.cwd(), "public"), directory);
  if (!relative || (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative))) {
    throw new Error("BACKUP_PUBLIC_DIRECTORY_FORBIDDEN");
  }
  return directory;
}

async function metadataDirectory() {
  const directory = backupDirectory();
  return backupDirectory(await realpath(/* turbopackIgnore: true */ directory));
}

export async function backupHistory(limit = 30) {
  let directory: string;
  let names: string[];
  try {
    directory = await metadataDirectory();
    names = await readdir(/* turbopackIgnore: true */ directory);
  }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
  const entries: BackupManifest[] = [];
  for (const name of names.filter(name => /^[\dTZ-]+-[a-f0-9]{12}\.json$/.test(name)).sort().reverse().slice(0, limit)) {
    try { entries.push(JSON.parse(await readFile(path.join(/* turbopackIgnore: true */ directory, name), "utf8")) as BackupManifest); }
    catch { /* An incomplete metadata file must not crash the owner status page. */ }
  }
  return entries;
}

export async function backupFailures() {
  try {
    const directory = await metadataDirectory();
    const names = (await readdir(/* turbopackIgnore: true */ directory)).filter(name => /^[\dTZ-]+-[a-f0-9]{12}\.failure\.json$/.test(name)).sort().reverse().slice(0, 10);
    return await Promise.all(names.map(async name => {
      const entry = JSON.parse(await readFile(path.join(/* turbopackIgnore: true */ directory, name), "utf8"));
      return { createdAt: String(entry.createdAt), code: /^BACKUP_[A-Z_]+$/.test(entry.code) ? String(entry.code) : "BACKUP_FAILED" };
    }));
  } catch { return []; }
}
