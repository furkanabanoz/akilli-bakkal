import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const currentMigration = "20261230010000_saas_service_desk";
const sha = (value) => createHash("sha256").update(value).digest("hex");

/** Validate exact checked-in migration history, not merely a row count. */
export function platformReleaseManifest(root = "prisma/migrations") {
  const names = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  if (names.length !== 60 || names.at(-1) !== currentMigration) throw new Error("WRONG_RELEASE_MANIFEST");
  return names.map((name) => {
    const lf = readFileSync(join(root, name, "migration.sql"), "utf8").replace(/\r\n/g, "\n");
    return { name, checksums: [sha(lf), sha(lf.replace(/\n/g, "\r\n"))] };
  });
}
export function verifyPlatformReleaseHistory(manifest, rows) {
  const known = new Map(manifest.map((item) => [item.name, item.checksums]));
  if (known.size !== 60 || !known.has(currentMigration)) throw new Error("WRONG_RELEASE_MANIFEST");
  const applied = new Set();
  for (const row of rows) {
    if (applied.has(row.migration_name) || !row.finished_at || row.rolled_back_at ||
        !known.get(row.migration_name)?.includes(row.checksum)) throw new Error("WRONG_MIGRATION_HISTORY");
    applied.add(row.migration_name);
  }
  const pending = [...known.keys()].filter((name) => !applied.has(name));
  if (pending.length > 1 || (pending.length === 1 && pending[0] !== currentMigration))
    throw new Error("WRONG_BASELINE");
  return { applied: applied.size, pending };
}
export async function inspectPlatformReleaseHistory(client) {
  const { rows } = await client.query('SELECT migration_name, checksum, finished_at, rolled_back_at FROM public."_prisma_migrations" ORDER BY migration_name');
  return verifyPlatformReleaseHistory(platformReleaseManifest(), rows);
}
