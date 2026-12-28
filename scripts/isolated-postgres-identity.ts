import { realpathSync } from "node:fs";

export const postgresIdentityQuery = "SELECT current_database() AS database, host(inet_server_addr()) AS host, inet_server_port() AS port, current_setting('data_directory') AS directory";

export type PostgresIdentity = { database: string; host: string; port: number; directory: string };

/** A matching TCP endpoint alone does not establish that the database is disposable. */
export function assertIsolatedPostgresIdentity(expected: PostgresIdentity, actual: PostgresIdentity | undefined) {
  const rejected = () => new Error("ISOLATED_POSTGRES_IDENTITY_MISMATCH");
  if (!actual || expected.host !== "127.0.0.1" || actual.database !== expected.database ||
      actual.host !== expected.host || actual.port !== expected.port) throw rejected();
  try {
    if (realpathSync(actual.directory) !== realpathSync(expected.directory)) throw rejected();
  } catch { throw rejected(); }
}
