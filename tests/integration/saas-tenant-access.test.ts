import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: (url: string): never => { throw new Error(`NEXT_REDIRECT:${url}`); } }));
import { prisma } from "@/lib/prisma";
import { assertCommercialQuota, assertCommercialWrite, getCommercialWriteError, readTenantAccess, requireCommercialWrite } from "@/lib/saas/tenant-access";

async function store(legacy = false) {
  return prisma.store.create({ data: { name: `SaaS ${randomUUID()}`, saasLegacyAccess: legacy } });
}
async function price(entitlements: { maxUsers?: number | null; maxProducts?: number | null; modules?: string[] } = { maxUsers: 2, maxProducts: 2, modules: ["INVENTORY", "POS", "CASH"] }) {
  const plan = await prisma.saasPlan.create({ data: { code: `P-${randomUUID()}`, name: "Tenant access fixture", enabled: true } });
  return prisma.saasPlanPrice.create({ data: { planId: plan.id, amountMinor: 1200, interval: "MONTH", version: 1, entitlements } });
}
async function subscribe(storeId: string, priceId: string, state: "TRIAL" | "ACTIVE" | "SUSPENDED" = "ACTIVE", end = Date.now() + 86_400_000) {
  return prisma.saasSubscription.create({ data: { storeId, priceId, state, accessUntil: new Date(end), graceUntil: null } });
}
const productData = (storeId: string, active = true) => ({ storeId, name: `Ürün ${randomUUID()}`, salePrice: "10", active });
const userData = (storeId: string, role: "OWNER" | "CASHIER", active = true) => ({ storeId, name: role, email: `${randomUUID()}@saas.invalid`, passwordHash: "test-only", active, role });

beforeEach(() => vi.stubEnv("SAAS_BILLING_ENABLED", "true"));
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await prisma.$disconnect(); });

describe("SaaS tenant-access PostgreSQL integration", () => {
  it("keeps all new and suspended stores unrestricted in free mode even if the enforcement flag is accidentally true", async () => {
    vi.stubEnv("SAAS_BILLING_ENABLED", "false");
    vi.stubEnv("SAAS_ENFORCE_SUBSCRIPTIONS", "true");
    const fresh = await store();
    const suspended = await store();
    const p = await price();
    await subscribe(suspended.id, p.id, "SUSPENDED", Date.now() - 10_000);
    for (const id of [fresh.id, suspended.id]) {
      expect(await readTenantAccess(id)).toMatchObject({ mode: "FULL", source: "DISABLED" });
      expect(await getCommercialWriteError(id, "SMART_ASSISTANT")).toBeNull();
      await expect(prisma.$transaction(tx => assertCommercialQuota(tx, id, "PRODUCT", 10_000))).resolves.toBeUndefined();
    }
  });

  it("keeps rollover disabled by default, differentiates legacy/new stores and enforces enrolled legacy expiry", async () => {
    const old = await store(true);
    const fresh = await store();
    const p = await price();
    vi.stubEnv("SAAS_ENFORCE_SUBSCRIPTIONS", "false");
    expect(await readTenantAccess(fresh.id)).toMatchObject({ mode: "FULL", source: "DISABLED" });
    vi.stubEnv("SAAS_ENFORCE_SUBSCRIPTIONS", "true");
    expect(await readTenantAccess(old.id)).toMatchObject({ mode: "FULL", source: "LEGACY" });
    expect(await readTenantAccess(fresh.id)).toMatchObject({ mode: "READ_ONLY", source: "UNENROLLED" });
    await expect(requireCommercialWrite(fresh.id, "POS")).rejects.toThrow("NEXT_REDIRECT:/subscription-required?reason=access");
    const sub = await subscribe(old.id, p.id, "ACTIVE", Date.now() - 1_000);
    expect(await readTenantAccess(old.id)).toMatchObject({ mode: "READ_ONLY", source: "SUBSCRIPTION" });
    await expect(prisma.$transaction(tx => assertCommercialWrite(tx, old.id, "POS"))).rejects.toThrow("SAAS_READ_ONLY");
    await prisma.saasSubscription.update({ where: { id: sub.id }, data: { graceUntil: new Date(Date.now() + 86_400_000) } });
    expect(await getCommercialWriteError(old.id, "POS")).toBeNull();
    await prisma.saasSubscription.update({ where: { id: sub.id }, data: { state: "SUSPENDED" } });
    expect(await getCommercialWriteError(old.id, "POS")).toBe("SAAS_READ_ONLY");
    expect(await readTenantAccess(randomUUID())).toMatchObject({ mode: "READ_ONLY", source: "INVALID" });
  });

  it("checks per-store module rights, rejects malformed entitlement snapshots, never destroys existing data", async () => {
    vi.stubEnv("SAAS_ENFORCE_SUBSCRIPTIONS", "true");
    const a = await store();
    const b = await store();
    const p = await price({ maxUsers: 1, maxProducts: null, modules: ["CUSTOMERS"] });
    const invalid = await price({});
    await subscribe(a.id, p.id);
    await subscribe(b.id, invalid.id);
    await prisma.product.create({ data: productData(a.id) });
    expect(await getCommercialWriteError(a.id, "CUSTOMERS")).toBeNull();
    expect(await getCommercialWriteError(a.id, "INVENTORY")).toBe("SAAS_MODULE_UNAVAILABLE");
    await expect(requireCommercialWrite(a.id, "INVENTORY")).rejects.toThrow("NEXT_REDIRECT:/subscription-required?reason=module");
    expect(await readTenantAccess(b.id)).toMatchObject({ mode: "READ_ONLY", source: "INVALID" });
    await expect(prisma.$transaction(tx => assertCommercialQuota(tx, a.id, "PRODUCT", 1))).rejects.toThrow("SAAS_MODULE_UNAVAILABLE");
    expect(await prisma.product.count({ where: { storeId: a.id } })).toBe(1);
    expect(await prisma.product.count({ where: { storeId: b.id } })).toBe(0);
  });

  it("counts active seats (owner included) and all catalog rows, serializing new additions without affecting another store", async () => {
    vi.stubEnv("SAAS_ENFORCE_SUBSCRIPTIONS", "true");
    const a = await store();
    const b = await store();
    const p = await price();
    await subscribe(a.id, p.id);
    await subscribe(b.id, p.id);
    await prisma.user.create({ data: userData(a.id, "OWNER") });
    await prisma.user.create({ data: userData(a.id, "CASHIER", false) });
    await prisma.product.create({ data: productData(a.id, false) });
    await prisma.product.create({ data: productData(b.id) });
    const addProduct = () => prisma.$transaction(async tx => {
      await assertCommercialQuota(tx, a.id, "PRODUCT", 1);
      return tx.product.create({ data: productData(a.id) });
    });
    const addUser = () => prisma.$transaction(async tx => {
      await assertCommercialQuota(tx, a.id, "USER", 1);
      return tx.user.create({ data: userData(a.id, "CASHIER") });
    });
    for (const add of [addProduct, addUser]) {
      const outcomes = await Promise.allSettled([add(), add()]);
      expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
      const failure = outcomes.find(result => result.status === "rejected");
      expect(failure && failure.status === "rejected" ? failure.reason : null).toMatchObject({ message: "SAAS_QUOTA_EXCEEDED" });
    }
    expect(await prisma.product.count({ where: { storeId: a.id } })).toBe(2);
    expect(await prisma.user.count({ where: { storeId: a.id, active: true } })).toBe(2);
    expect(await prisma.user.count({ where: { storeId: a.id } })).toBe(3);
    expect(await prisma.product.count({ where: { storeId: b.id } })).toBe(1);
    await expect(prisma.$transaction(tx => assertCommercialQuota(tx, a.id, "PRODUCT", 0))).resolves.toBeUndefined();
    await expect(prisma.$transaction(tx => assertCommercialQuota(tx, a.id, "PRODUCT", -1))).rejects.toThrow("SAAS_INVALID_QUOTA");
  });
});
