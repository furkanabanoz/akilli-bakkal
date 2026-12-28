import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { backupDirectory, encryptionKey, fileSha256, openArchive, postgresEnvironment, sealArchive } from "../../src/lib/backup/archive";

describe("encrypted backup boundary", () => {
  it("round-trips an encrypted stream and rejects corruption and the wrong key", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "ak-backup-test-"));
    try {
      const file = path.join(directory, "archive");
      const secret = Buffer.from("private customer and financial rows ".repeat(8192));
      const key = randomBytes(32);
      const plainHash = await sealArchive(Readable.from(secret), file, key);
      expect((await readFile(file)).includes(secret.subarray(0, 60))).toBe(false);
      const chunks: Buffer[] = [];
      const restored = await openArchive(file, key, new Writable({ write(chunk, _encoding, done) { chunks.push(chunk); done(); } }));
      expect(Buffer.concat(chunks)).toEqual(secret);
      expect(restored).toBe(plainHash);
      const sink = () => new Writable({ write(_chunk, _encoding, done) { done(); } });
      await expect(openArchive(file, randomBytes(32), sink())).rejects.toThrow();
      const before = await fileSha256(file);
      const corrupted = await readFile(file); corrupted[30] ^= 1;
      await writeFile(file, corrupted);
      expect(await fileSha256(file)).not.toBe(before);
      await expect(openArchive(file, key, sink())).rejects.toThrow();
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
  it("requires a portable 256-bit key, rejects public storage and keeps credentials out of arguments", () => {
    expect(() => encryptionKey("weak")).toThrow("BACKUP_KEY_REQUIRED");
    expect(encryptionKey(randomBytes(32).toString("base64"))).toHaveLength(32);
    expect(() => backupDirectory(path.resolve("public", "backups"))).toThrow("BACKUP_PUBLIC_DIRECTORY_FORBIDDEN");
    const env = postgresEnvironment("postgresql://test:p%40ss@localhost:5544/testdb?sslmode=disable");
    expect(env.PGPASSWORD).toBe("p@ss");
    expect(env.PGSSLMODE).toBe("disable");
  });
  it("does not inherit libpq host-address or service overrides", () => {
    vi.stubEnv("PGHOSTADDR", "192.0.2.1");
    vi.stubEnv("PGSERVICE", "unrelated-service");
    vi.stubEnv("PGSERVICEFILE", "/unrelated/service.conf");
    if (process.platform !== "win32") vi.stubEnv("pghostaddr", "192.0.2.2");
    try {
      const env = postgresEnvironment("postgresql://test:synthetic@127.0.0.1:5544/testdb?sslmode=disable");
      expect(env).toMatchObject({ PGHOST: "127.0.0.1", PGPORT: "5544", PGDATABASE: "testdb", PGUSER: "test" });
      expect(env.PGHOSTADDR).toBeUndefined();
      expect(env.PGSERVICE).toBeUndefined();
      expect(env.PGSERVICEFILE).toBeUndefined();
      expect(env.pghostaddr).toBeUndefined();
      expect(process.env.PGHOSTADDR).toBe("192.0.2.1");
    } finally { vi.unstubAllEnvs(); }
  });

});
