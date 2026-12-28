import { mkdtempSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { requireResetTestTarget, verifyResetTestIdentity } from "../../scripts/reset-target";

const temporary = mkdtempSync(join(tmpdir(), "ak-procurement-"));
const directory = join(temporary, "cluster");
mkdirSync(directory);
afterAll(() => rmSync(temporary, { recursive: true, force: true }));
const database = "akilli_bakkal_acceptance_test_abcdef123456";
const url = `postgresql://tester:synthetic@127.0.0.1:12345/${database}?sslmode=disable`;
const env = { AKILLI_BAKKAL_TEST_RUN: "1", AKILLI_BAKKAL_TEST_SERVER: database,
  AKILLI_BAKKAL_RESET_TEST_DATA_DIRECTORY: directory };
const forbidden = "FULL_WIPE_PRODUCTION_FORBIDDEN";

describe("full wipe test target", () => {
  it("requires the harness and exact loopback URL", () => {
    expect(requireResetTestTarget(new URL(url), env)).toEqual({ database, host: "127.0.0.1", port: 12345, directory: realpathSync(directory) });
    for (const candidate of [url.replace("127.0.0.1", "localhost"), url.replace("127.0.0.1", "example.net"),
      url.replace(":12345", ""), url.replace("tester:", "other:"), url.replace(database, "postgres"),
      url + "&host=example.net", url + "&database=postgres", url + "&sslmode=require", url + "#fragment"]) {
      expect(() => requireResetTestTarget(new URL(candidate), env)).toThrow(forbidden);
    }
    for (const invalid of [{}, { ...env, AKILLI_BAKKAL_TEST_RUN: "0" },
      { ...env, AKILLI_BAKKAL_TEST_SERVER: "other" },
      { ...env, AKILLI_BAKKAL_RESET_TEST_DATA_DIRECTORY: tmpdir() }]) {
      expect(() => requireResetTestTarget(new URL(url), invalid)).toThrow(forbidden);
    }
  });
  it("rejects a different connected database, port, address or data directory", () => {
    const target = requireResetTestTarget(new URL(url), env);
    expect(() => verifyResetTestIdentity(target, target)).not.toThrow();
    for (const invalid of [undefined, { ...target, database: "postgres" }, { ...target, host: "10.0.0.1" },
      { ...target, port: 5432 }, { ...target, directory: tmpdir() }]) {
      expect(() => verifyResetTestIdentity(target, invalid)).toThrow(forbidden);
    }
  });
});
