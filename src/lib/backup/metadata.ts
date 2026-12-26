import { readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";

export type BackupKind = "manual" | "daily" | "weekly" | "monthly";
export type BackupManifest = {
  version: 1; id: string; createdAt: string; kind: BackupKind;
  bytes: number; sha256: string; plaintextSha256: string;
  encryption: "AES-256-GCM"; archiveVerifiedAt: string; restoreVerifiedAt?: string;
};

const backupKinds = new Set<BackupKind>(["manual", "daily", "weekly", "monthly"]);
const sha256Pattern = /^[a-f0-9]{64}$/;
const backupIdPattern = /^[\dTZ-]+-[a-f0-9]{12}$/;

function validDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isBackupManifest(value: unknown): value is BackupManifest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const manifest = value as Partial<BackupManifest>;
  return manifest.version === 1 &&
    typeof manifest.id === "string" && backupIdPattern.test(manifest.id) &&
    validDate(manifest.createdAt) &&
    typeof manifest.kind === "string" && backupKinds.has(manifest.kind) &&
    typeof manifest.bytes === "number" && Number.isSafeInteger(manifest.bytes) && manifest.bytes >= 0 &&
    typeof manifest.sha256 === "string" && sha256Pattern.test(manifest.sha256) &&
    typeof manifest.plaintextSha256 === "string" && sha256Pattern.test(manifest.plaintextSha256) &&
    manifest.encryption === "AES-256-GCM" &&
    validDate(manifest.archiveVerifiedAt) &&
    (manifest.restoreVerifiedAt === undefined || validDate(manifest.restoreVerifiedAt));
}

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
  for (const name of names.filter(name => /^[\dTZ-]+-[a-f0-9]{12}\.json$/.test(name)).sort().reverse()) {
    if (entries.length >= limit) break;
    try {
      const parsed: unknown = JSON.parse(await readFile(path.join(/* turbopackIgnore: true */ directory, name), "utf8"));
      if (isBackupManifest(parsed)) entries.push(parsed);
    }
    catch { /* An incomplete metadata file must not crash the owner status page. */ }
  }
  return entries;
}

export async function backupFailures() {
  try {
    const directory = await metadataDirectory();
    const names = (await readdir(/* turbopackIgnore: true */ directory)).filter(name => /^[\dTZ-]+-[a-f0-9]{12}\.failure\.json$/.test(name)).sort().reverse();
    const entries: Array<{ createdAt: string; code: string }> = [];
    for (const name of names) {
      if (entries.length >= 10) break;
      try {
        const parsed: unknown = JSON.parse(await readFile(path.join(/* turbopackIgnore: true */ directory, name), "utf8"));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
        const entry = parsed as { createdAt?: unknown; code?: unknown };
        if (!validDate(entry.createdAt)) continue;
        entries.push({
          createdAt: entry.createdAt,
          code: typeof entry.code === "string" && /^BACKUP_[A-Z_]+$/.test(entry.code) ? entry.code : "BACKUP_FAILED",
        });
      } catch {
        continue;
      }
    }
    return entries;
  } catch { return []; }
}
