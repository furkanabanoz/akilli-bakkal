import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ owner: vi.fn(), store: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth-guard", () => ({ requireWorkspaceRole: mocks.owner }));
vi.mock("@/lib/prisma", () => ({ prisma: { store: { findUniqueOrThrow: mocks.store } } }));

import { loadOwnerOnboarding, ownerOnboardingSteps } from "../../src/lib/saas/owner-onboarding";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.owner.mockResolvedValue({ storeId: "verified-tenant" });
});

describe("owner setup guidance", () => {
  it("checks owner authorization before querying any tenant data", async () => {
    mocks.owner.mockRejectedValue(new Error("denied"));
    await expect(loadOwnerOnboarding()).rejects.toThrow("denied");
    expect(mocks.owner).toHaveBeenCalledWith(["OWNER"], "/subscription");
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it("uses the verified store scope, selects bounded existence indicators, and never returns identifiers", async () => {
    mocks.store.mockResolvedValue({
      accountingStatus: "PREPARING", products: [{ id: "product-secret" }],
      inventories: [], cashSessions: [], sales: [],
    });
    const data = await loadOwnerOnboarding();
    expect(mocks.store).toHaveBeenCalledWith({
      where: { id: "verified-tenant" },
      select: {
        accountingStatus: true,
        products: { where: { active: true, salePrice: { gt: 0 } }, select: { id: true }, take: 1 },
        inventories: { where: { quantity: { gt: 0 }, product: { storeId: "verified-tenant", active: true, salePrice: { gt: 0 } } }, select: { id: true }, take: 1 },
        cashSessions: { select: { id: true }, take: 1 },
        sales: { where: { status: { not: "VOIDED" } }, select: { id: true }, take: 1 },
      },
    });
    expect(data).toEqual({ productReady: true, stockAvailable: false, cashOpenedBefore: false, firstSaleRecorded: false, accountingStatus: "PREPARING" });
    expect(JSON.stringify(data)).not.toContain("secret");
    expect(ownerOnboardingSteps(data).map(step => step.done)).toEqual([true, true, false, false]);
  });

  it("provides real action routes for a fresh verified tenant and keeps historical cash/sale milestones distinct", async () => {
    mocks.store.mockResolvedValue({ accountingStatus: "LEGACY", products: [], inventories: [], cashSessions: [], sales: [] });
    const fresh = await loadOwnerOnboarding();
    expect(ownerOnboardingSteps(fresh).filter(step => !step.done).map(step => step.href)).toEqual(["/products", "/cash", "/sales"]);
    mocks.store.mockResolvedValue({ accountingStatus: "ACTIVE", products: [{ id: "p" }], inventories: [], cashSessions: [{ id: "c" }], sales: [{ id: "s" }] });
    const established = await loadOwnerOnboarding();
    expect(ownerOnboardingSteps(established).every(step => step.done)).toBe(true);
    expect(established.stockAvailable).toBe(false);
  });
});
