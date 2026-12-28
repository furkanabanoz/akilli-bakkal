import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname } from "node:path";

const forbidden = () => new Error("FULL_WIPE_PRODUCTION_FORBIDDEN: use a verified catalog-preserving reset workflow");

// A plausible database name is not proof of isolation. Only the test harness
// may authorize a full wipe, and the connected instance must independently match.
export function requireResetTestTarget(url: URL, env: Readonly<Record<string, string | undefined>>) {
  const database = url.pathname.slice(1);
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      url.hostname !== "127.0.0.1" || !url.port || url.username !== "tester" || !url.password ||
      !/^akilli_bakkal_acceptance_test_[a-f0-9]{12}$/.test(database) ||
      url.search !== "?sslmode=disable" || url.hash ||
      env.AKILLI_BAKKAL_TEST_RUN !== "1" || env.AKILLI_BAKKAL_TEST_SERVER !== database ||
      !env.AKILLI_BAKKAL_RESET_TEST_DATA_DIRECTORY) throw forbidden();
  let directory: string;
  try {
    directory = realpathSync(env.AKILLI_BAKKAL_RESET_TEST_DATA_DIRECTORY);
    const root = realpathSync(tmpdir());
    if (basename(directory) !== "cluster" || dirname(dirname(directory)) !== root ||
        !basename(dirname(directory)).startsWith("ak-procurement-")) throw forbidden();
  } catch { throw forbidden(); }
  return { database, host: url.hostname, port: Number(url.port), directory };
}

type ResetTestTarget = ReturnType<typeof requireResetTestTarget>;

export function verifyResetTestIdentity(target: ResetTestTarget, identity: {
  database: string; host: string; port: number; directory: string;
} | undefined) {
  if (!identity || identity.database !== target.database || identity.host !== target.host ||
      identity.port !== target.port) throw forbidden();
  try {
    if (realpathSync(identity.directory) !== target.directory) throw forbidden();
  } catch { throw forbidden(); }
}
