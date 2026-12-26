import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { backupFailures, backupHistory, type BackupManifest } from "@/lib/backup/metadata";

const previousDirectory = process.env.BACKUP_DIRECTORY;
let temporaryDirectory: string | undefined;

afterEach(async () => {
  if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
  temporaryDirectory = undefined;
  if (previousDirectory === undefined) delete process.env.BACKUP_DIRECTORY;
  else process.env.BACKUP_DIRECTORY = previousDirectory;
});

describe("backupHistory metadata validation", () => {
  it("keeps writer-compatible manifests and skips malformed or incomplete JSON", async () => {
    temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "backup-metadata-unit-"));
    process.env.BACKUP_DIRECTORY = temporaryDirectory;

    const validId = "2026-12-26T00-00-00-000Z-aabbccddeeff";
    const valid: BackupManifest = {
      version: 1,
      id: validId,
      createdAt: "2026-12-26T00:00:00.000Z",
      kind: "manual",
      bytes: 123,
      sha256: "a".repeat(64),
      plaintextSha256: "b".repeat(64),
      encryption: "AES-256-GCM",
      archiveVerifiedAt: "2026-12-26T00:01:00.000Z",
    };

    const files: Array<[string, unknown | string]> = [
      [`${validId}.json`, valid],
      ["2026-12-26T00-00-01-000Z-bbccddeeff00.json", "{\"version\":1"],
      ["2026-12-26T00-00-02-000Z-ccddeeff0011.json", null],
      ["2026-12-26T00-00-03-000Z-ddeeff001122.json", { ...valid, id: "2026-12-26T00-00-03-000Z-ddeeff001122", createdAt: "not-a-date" }],
      ["2026-12-26T00-00-04-000Z-eeff00112233.json", { ...valid, id: "2026-12-26T00-00-04-000Z-eeff00112233", bytes: -1 }],
    ];
    for (const [name, value] of files) {
      await writeFile(path.join(temporaryDirectory, name), typeof value === "string" ? value : JSON.stringify(value));
    }

    await expect(backupHistory()).resolves.toEqual([valid]);
    await expect(backupHistory(1)).resolves.toEqual([valid]);
  });

  it("keeps valid failure metadata when another failure file is malformed", async () => {
    temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "backup-failures-unit-"));
    process.env.BACKUP_DIRECTORY = temporaryDirectory;

    await writeFile(path.join(temporaryDirectory, "2026-12-26T00-00-00-000Z-aabbccddeeff.failure.json"), JSON.stringify({
      createdAt: "2026-12-26T00:00:00.000Z", code: "BACKUP_CHECKSUM_MISMATCH",
    }));
    await writeFile(path.join(temporaryDirectory, "2026-12-26T00-00-01-000Z-bbccddeeff00.failure.json"), JSON.stringify({
      createdAt: "2026-12-26T00:01:00.000Z", code: "DROP_TABLE",
    }));
    await writeFile(path.join(temporaryDirectory, "2026-12-26T00-00-02-000Z-ccddeeff0011.failure.json"), "{\"createdAt\":");
    await writeFile(path.join(temporaryDirectory, "2026-12-26T00-00-03-000Z-ddeeff001122.failure.json"), "null");
    await writeFile(path.join(temporaryDirectory, "2026-12-26T00-00-04-000Z-eeff00112233.failure.json"), JSON.stringify({ code: "BACKUP_FAILED" }));
    for (let second = 10; second < 20; second++) {
      await writeFile(path.join(temporaryDirectory, `2026-12-26T00-00-${second}-000Z-aabbccddeeff.failure.json`), "null");
    }

    await expect(backupFailures()).resolves.toEqual([
      { createdAt: "2026-12-26T00:01:00.000Z", code: "BACKUP_FAILED" },
      { createdAt: "2026-12-26T00:00:00.000Z", code: "BACKUP_CHECKSUM_MISMATCH" },
    ]);
  });
});
