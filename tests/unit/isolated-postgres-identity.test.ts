import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertIsolatedPostgresIdentity } from "../../scripts/isolated-postgres-identity";

describe("isolated restore cluster identity", () => {
  it("rejects an incorrect database, address, port, or physical data directory", () => {
    const root = mkdtempSync(join(tmpdir(), "ak-backup-identity-"));
    try {
      const directory = join(root, "cluster");
      const different = join(root, "different");
      mkdirSync(directory); mkdirSync(different);
      const expected = { database: "postgres", host: "127.0.0.1", port: 43210, directory };
      expect(() => assertIsolatedPostgresIdentity(expected, expected)).not.toThrow();
      for (const actual of [undefined, { ...expected, database: "production" }, { ...expected, host: "10.0.0.1" },
        { ...expected, port: 5432 }, { ...expected, directory: different }, { ...expected, directory: join(root, "missing") }]) {
        expect(() => assertIsolatedPostgresIdentity(expected, actual)).toThrow("ISOLATED_POSTGRES_IDENTITY_MISMATCH");
      }
      const remote = { ...expected, host: "10.0.0.1" };
      expect(() => assertIsolatedPostgresIdentity(remote, remote)).toThrow("ISOLATED_POSTGRES_IDENTITY_MISMATCH");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
