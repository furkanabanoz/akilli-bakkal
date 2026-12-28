import { createHash } from "node:crypto";
import type { Client } from "pg";

const quote = (identifier: string) => '"' + identifier.replaceAll('"', '""') + '"';

/** A stable projection of original public columns, so additive migrations are not mistaken for data loss. */
export async function capturePublicDataPlan(client: Client) {
  const existing = (await client.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename")).rows;
  const columns = (await client.query<{ table_name: string; column_name: string; data_type: string }>("SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position")).rows;
  return existing.map(({ tablename }) => ({ tablename, projection: columns.filter(column => column.table_name === tablename).map(column => {
    const name = quote(column.column_name);
    // Canonicalize insignificant numeric zeros; preserve all other column values.
    return column.data_type === "numeric" ? `trim_scale(${name}) AS ${name}` : name;
  }).join(", ") }));
}

/** Non-secret comparison evidence for the isolated migration/restore drill, not an archive authentication mechanism. */
export async function publicDataDigest(client: Client, plan: Awaited<ReturnType<typeof capturePublicDataPlan>>) {
  const rows = [];
  for (const { tablename, projection } of plan) {
    const value = await client.query(`SELECT count(*)::text AS count, md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' ORDER BY md5(to_jsonb(t)::text)), '')) AS hash FROM (SELECT ${projection} FROM public.${quote(tablename)}) t`);
    rows.push({ table: tablename, ...value.rows[0] });
  }
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}
