import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { prisma } from "@/lib/prisma";

const tables = ["SaasPlan", "SaasPlanPrice", "SaasSubscription", "SaasPlatformAdmin", "SaasPayment", "SaasPlatformAudit", "SaasPaymentReversal", "SaasPlatformSession", "SaasPlatformAuthThrottle", "SaasSupportTicket", "SaasSupportMessage", "SaasAnnouncement"];
afterAll(async () => { await prisma.$disconnect(); });

describe("SaaS migration PostgreSQL policy", () => {
  it("enables deny-by-default RLS on every platform billing and credential table", async () => {
    const rows = await prisma.$queryRaw<{ name: string; enabled: boolean }[]>`SELECT relname AS name, relrowsecurity AS enabled FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'Saas%' AND relkind = 'r'`;
    for (const table of tables) expect(rows).toContainEqual({ name: table, enabled: true });
    const policies = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_policies WHERE schemaname = 'public' AND tablename LIKE 'Saas%'`;
    expect(policies).toEqual([]);
    const existingRoleGrants = await prisma.$queryRaw<{ name: string; privilege: boolean }[]>`SELECT rolname || ':' || relname AS name, has_table_privilege(pg_roles.oid, rel.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS privilege FROM pg_roles CROSS JOIN (SELECT oid, relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND relname LIKE 'Saas%') rel WHERE rolname IN ('anon','authenticated')`;
    expect(existingRoleGrants.filter(row => row.privilege)).toEqual([]);
    const role = "saas_rls_test_" + randomUUID().replaceAll("-", "");
    const name = "RLS test " + randomUUID();
    const plan = await prisma.saasPlan.create({ data: {code: randomUUID(), name} });
    // Even an explicitly granted direct database role must see no platform rows.
    await prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe('CREATE ROLE "' + role + '" NOLOGIN');
      await tx.$executeRawUnsafe('GRANT USAGE ON SCHEMA public TO "' + role + '"');
      await tx.$executeRawUnsafe('GRANT SELECT ON "SaasPlan" TO "' + role + '"');
      await tx.$executeRawUnsafe('SET LOCAL ROLE "' + role + '"');
      const denied = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SaasPlan" WHERE id = ${plan.id}`;
      expect(denied).toEqual([]);
      await tx.$executeRawUnsafe('RESET ROLE');
      await tx.$executeRawUnsafe('DROP OWNED BY "' + role + '"');
      await tx.$executeRawUnsafe('DROP ROLE "' + role + '"');
    });
    expect(await prisma.saasPlan.findUnique({where:{id:plan.id}})).toMatchObject({name});
  });
  it("creates post-migration tenants without implicit grandfathering", async () => {
    const fresh = await prisma.store.create({ data: {name: "New SaaS store " + randomUUID()} });
    expect(fresh.saasLegacyAccess).toBe(false);
    expect(fresh.saasQuotaRevision).toBe(BigInt(0));
  });
});
