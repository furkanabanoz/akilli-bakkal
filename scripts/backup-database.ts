import "dotenv/config";
import { createBackup, type BackupKind } from "../src/lib/backup/archive";

const kind = process.argv[2] || "manual";
if (!["manual", "daily", "weekly", "monthly"].includes(kind)) {
  console.error("Kullanım: npx tsx scripts/backup-database.ts [manual|daily|weekly|monthly]");
  process.exitCode = 1;
} else {
  createBackup(kind as BackupKind).then(result => {
    console.log(JSON.stringify({ id: result.id, bytes: result.bytes, sha256: result.sha256, verified: true }));
  }).catch(() => {
    console.error("Yedekleme tamamlanamadı. Özel yedekleme geçmişini ve sunucu yapılandırmasını kontrol edin.");
    process.exitCode = 1;
  });
}
