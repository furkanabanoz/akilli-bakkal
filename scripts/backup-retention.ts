import "dotenv/config";
import path from "node:path";
import { unlink } from "node:fs/promises";
import { backupDirectory, backupHistory, encryptionKey, verifyArchive, type BackupKind } from "../src/lib/backup/archive";

async function main() {
  const days = Number(process.env.BACKUP_RETENTION_DAYS);
  if (!Number.isInteger(days) || days < 7) throw new Error("BACKUP_RETENTION_DAYS must be at least 7; no files removed");
  const directory = backupDirectory();
  const history = await backupHistory(Number.MAX_SAFE_INTEGER);
  const keep = new Set<string>();
  for (const kind of ["manual", "daily", "weekly", "monthly"] as BackupKind[]) {
    const newest = history.filter(item => item.kind === kind).slice(0, 2);
    for (const item of newest) { await verifyArchive(directory, item, encryptionKey()); keep.add(item.id); }
  }
  const candidates = history.filter(item => !keep.has(item.id) && Date.parse(item.createdAt) < Date.now() - days * 86_400_000);
  const apply = process.argv.includes("--apply");
  for (const item of candidates) {
    if (!/^[\dTZ-]+-[a-f0-9]{12}$/.test(item.id)) throw new Error("BACKUP_INVALID_ID");
    console.log(JSON.stringify({ id: item.id, action: apply ? "remove" : "preview" }));
    if (apply) {
      await unlink(path.join(directory, `${item.id}.akbackup`));
      await unlink(path.join(directory, `${item.id}.json`));
    }
  }
}

main().catch(() => { console.error("Saklama politikası tamamlanamadı; yapılandırmayı ve yedekleri kontrol edin."); process.exitCode = 1; });
