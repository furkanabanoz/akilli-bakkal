import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  owner: vi.fn(), store: vi.fn(), prices: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth-guard", () => ({ requireWorkspaceRole: mocks.owner }));
vi.mock("@/lib/prisma", () => ({ prisma: { store: { findUniqueOrThrow: mocks.store }, saasPlanPrice: { findMany: mocks.prices } } }));

import { freeAccessEntitlements, loadOwnerSubscription, publishedSaasPlans } from "../../src/lib/saas/customer-portal";
import { bankTransferConfig, billingHistoryPage, entitlementPresentation, formatSaasMoney, supportEmail, supportHref, turkishIban } from "../../src/lib/saas/customer-presentation";

const entitlements = { maxUsers: 5, maxProducts: null, modules: ["POS", "INVENTORY", "CASH"] };
const owner = { storeId: "own-store", storeName: "My shop" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SAAS_BILLING_ENABLED", "true");
  mocks.owner.mockResolvedValue(owner);
  vi.stubEnv("SAAS_SUPPORT_EMAIL", "support@example.invalid");
  // Synthetic check-digit-valid illustration; never used to pay.
  vi.stubEnv("SAAS_BANK_IBAN", "TR470000000000000000000000");
  vi.stubEnv("SAAS_BANK_BENEFICIARY", "Synthetic platform");
  vi.stubEnv("SAAS_BANK_ACCOUNT_NAMESPACE", "TEST-BANK");
});
afterEach(() => vi.unstubAllEnvs());

describe("owner subscription read boundary", () => {
  it("authorizes OWNER before any database read", async () => {
    mocks.owner.mockRejectedValue(new Error("role denied"));
    await expect(loadOwnerSubscription(1)).rejects.toThrow("role denied");
    expect(mocks.owner).toHaveBeenCalledWith(["OWNER"], "/subscription");
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.prices).not.toHaveBeenCalled();
  });

  it("uses only authenticated store scope and explicitly returns legacy/pending without payment instructions", async () => {
    mocks.store.mockResolvedValue({ saasLegacyAccess: true, saasSubscription: null });
    const result = await loadOwnerSubscription(1);
    expect(mocks.store.mock.calls[0][0].where).toEqual({ id: owner.storeId });
    expect(result).toMatchObject({ legacyAccess: true, subscription: null, bank: null, payments: [] });
    mocks.store.mockResolvedValue({ saasLegacyAccess: false, saasSubscription: null });
    expect(await loadOwnerSubscription(999)).toMatchObject({ legacyAccess: false, subscription: null, page: 1 });
  });

  it("projects only owner payment metadata, never admin credentials or bank-reference identifiers", async () => {
    const payment = { id: "receipt", amountMinor: 12500, receivedAt: new Date(), periodStart: new Date(), periodEnd: new Date(), price: { interval: "MONTH", version: 1 }, reversal: { createdAt: new Date() } };
    const storeFixture = {
      saasLegacyAccess: false,
      saasSubscription: {
        state: "ACTIVE", accessUntil: new Date(Date.now() + 86400000), graceUntil: null,
        price: { amountMinor: 12500, interval: "MONTH", version: 1, entitlements, plan: { name: "Starter", enabled: true } },
        payments: Array.from({ length: 26 }, (_, index) => ({ ...payment, id: `receipt-${index}` })),
      },
    };
    mocks.store.mockResolvedValue(storeFixture);
    const result = await loadOwnerSubscription(3);
    const query = mocks.store.mock.calls[0][0];
    expect(query.where).toEqual({ id: "own-store" });
    expect(query.select.saasSubscription.select.payments).toMatchObject({ skip: 50, take: 26, select: { amountMinor: true, reversal: { select: { createdAt: true } } } });
    expect(JSON.stringify(query)).not.toMatch(/bankReference|recordedBy|identitySubject|passwordHash|reason/);
    expect(result).toMatchObject({ subscription: { plan: "Starter", access: "FULL" }, page: 3, hasNext: true });
    expect(result.payments).toHaveLength(25);
    expect(result.bank).not.toBeNull();
    vi.stubEnv("SAAS_BILLING_ENABLED", "false");
    expect(await loadOwnerSubscription(3)).toMatchObject({ freeAccess: true, enforcementEnabled: false, bank: null });
    vi.stubEnv("SAAS_BILLING_ENABLED", "true");
    vi.stubEnv("SAAS_BANK_ACCOUNT_NAMESPACE", "");
    expect((await loadOwnerSubscription(3)).bank).toBeNull();
    storeFixture.saasSubscription.price.entitlements = { ...entitlements, modules: ["POS"] };
    expect((await loadOwnerSubscription(3)).subscription?.access).toBe("READ_ONLY");
  });
});

describe("public plan projection", () => {
  it("free mode never queries or advertises paid plans and lists all standard modules", async () => {
    vi.stubEnv("SAAS_BILLING_ENABLED", "false");
    expect(await publishedSaasPlans()).toEqual([]);
    expect(mocks.prices).not.toHaveBeenCalled();
    expect(freeAccessEntitlements()).toMatchObject({ users: "Sınırsız", products: "Sınırsız" });
    expect(freeAccessEntitlements().modules).toHaveLength(8);
    mocks.store.mockResolvedValue({ saasLegacyAccess: false, saasSubscription: null });
    vi.stubEnv("SAAS_ENFORCE_SUBSCRIPTIONS", "true");
    expect(await loadOwnerSubscription(1)).toMatchObject({ freeAccess: true, enforcementEnabled: false, bank: null });
  });

  it("requests enabled plans and only highest immutable price version per plan/interval", async () => {
    mocks.prices.mockResolvedValue([
      { amountMinor: 123450, interval: "YEAR", entitlements, plan: { code: "STARTER", name: "Starter" } },
      { amountMinor: 10000, interval: "MONTH", entitlements, plan: { code: "STARTER", name: "Starter" } },
    ]);
    const plans = await publishedSaasPlans();
    expect(mocks.prices).toHaveBeenCalledWith(expect.objectContaining({ where: { currency: "TRY", plan: { enabled: true } }, distinct: ["planId", "interval"], orderBy: [{ planId: "asc" }, { interval: "asc" }, { version: "desc" }] }));
    expect(plans).toMatchObject([{ interval: "MONTH", amountMinor: 10000 }, { interval: "YEAR", amountMinor: 123450 }]);
    expect(JSON.stringify(plans)).not.toMatch(/secret|storeId|adminId/);
    expect(mocks.owner).not.toHaveBeenCalled();
  });
  it("fails closed rather than displaying invalid advertised commercial entitlements", async () => {
    mocks.prices.mockResolvedValue([{ amountMinor: 100, interval: "MONTH", entitlements: { modules: ["PRIVATE"] }, plan: { code: "X", name: "X" } }]);
    await expect(publishedSaasPlans()).rejects.toThrow();
  });
});

describe("defensive Turkish presentation", () => {
  it("never displays unknown entitlement fields or modules", () => {
    expect(entitlementPresentation({ maxUsers: 5, maxProducts: null, modules: ["POS", "POS", "__proto__", "PRIVATE"], adminToken: "secret" })).toEqual({ users: "5", products: "Sınırsız", modules: ["Satış noktası"] });
    expect(entitlementPresentation({ maxUsers: -1, maxProducts: 1.5, modules: {} })).toEqual({ users: null, products: null, modules: [] });
    expect(formatSaasMoney(12345)).toMatch(/123,45/);
  });
  it("bounds page numbers; validates mailto and operator-supplied Turkish IBAN", () => {
    expect([undefined, ["2"], "-2", "1.1", "99999", "0", "10"].map(billingHistoryPage)).toEqual([1, 1, 1, 1, 1, 1, 10]);
    expect(supportEmail("x@example.invalid\r\nBcc: other@example.invalid")).toBeNull();
    expect(supportHref("x@example.invalid", "Yenileme & paket")).toContain("subject=Yenileme%20%26%20paket");
    // Valid checksum with a synthetic all-zero BBAN; no real recipient is implied.
    const valid = Array.from({ length: 100 }, (_, i) => `TR${String(i).padStart(2, "0")}${"0".repeat(22)}`).find(value => turkishIban(value));
    expect(valid).toBeTruthy();
    expect(bankTransferConfig(valid, "Sentetik alıcı")?.beneficiary).toBe("Sentetik alıcı");
    expect(bankTransferConfig(valid, "invalid\nrecipient")).toBeNull();
    expect(turkishIban("TR000000000000000000000000")).toBeNull();
  });
});
