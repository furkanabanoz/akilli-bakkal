import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const authState = vi.hoisted(() => ({ session: undefined as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => authState.session) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string): never => { throw new Error(`NEXT_REDIRECT:${url}`); },
}));
vi.mock("@/app/(workspace)/purchases/purchase-form", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import PurchasesPage from "@/app/(workspace)/purchases/page";

async function fixture(label: string) {
  const store = await prisma.store.create({ data: { name: `${label} ${randomUUID()}`, accountingStatus: "LEGACY" } });
  const supplier = await prisma.supplier.create({ data: { storeId: store.id, name: `${label} tedarikçi` } });
  const user = await prisma.user.create({ data: {
    storeId: store.id, name: `${label} owner`, email: `${randomUUID()}@purchase.invalid`, passwordHash: "test-only", role: "OWNER",
  } });
  const category = await prisma.category.create({ data: { storeId: store.id, name: "Test" } });
  const product = await prisma.product.create({ data: {
    storeId: store.id, categoryId: category.id, name: "Güncel ürün adı", purchasePrice: "77", salePrice: "100", vatRate: "10", minStock: "1",
  } });
  const purchase = async (invoiceNumber: string, date: Date | null, historicalName: string) => prisma.purchase.create({ data: {
    storeId: store.id, supplierId: supplier.id, userId: user.id, invoiceNumber, invoiceDate: date,
    createdAt: new Date("2026-12-10T12:00:00Z"), total: "22", paidAmount: "5", netAmount: "20", vatAmount: "2", discountAmount: "0",
    items: { create: { productId: product.id, productName: historicalName, unit: "PIECE", quantity: "2", unitCost: "10", lineTotal: "22",
      netAmount: "20", vatRate: "10", vatAmount: "2", discountAmount: "0", priceIncludesVat: false } },
  } });
  return { store, user, purchase };
}

const signIn = (user: { id: string; storeId: string; authVersion: number }) => {
  authState.session = { user: { id: user.id, storeId: user.storeId, authVersion: user.authVersion } };
};
const render = async (params: Record<string, string> = {}) => renderToStaticMarkup(await PurchasesPage({ searchParams: Promise.resolve(params) }));

describe("PostgreSQL purchase history disclosure and filters", () => {
  afterAll(async () => { await prisma.$disconnect(); });

  it("shows snapshot items in native expandable invoices, searches across pages and isolates stores", async () => {
    const own = await fixture("Yerel");
    const foreign = await fixture("Yabancı");
    await own.purchase("OWN-OLD", new Date("2026-12-01T00:00:00Z"), "Tarihi Bisküvi");
    await foreign.purchase("FOREIGN-SECRET", new Date("2026-12-01T00:00:00Z"), "Tarihi Bisküvi");
    await own.purchase("LEGACY-DATE", null, "Tarihi Süt");
    await Promise.all(Array.from({ length: 25 }, (_, i) =>
      own.purchase(`BULK-${i}`, new Date("2026-12-10T00:00:00Z"), "Tarihi Süt")));
    signIn(own.user);
    const all = await render();
    expect((all.match(/<details\b/g) ?? []).length).toBe(25);
    expect(all).toContain("Sayfa 1 / 2");
    expect(all).not.toContain("FOREIGN-SECRET");

    const matching = await render({ q: "Bisküvi", page: "999" });
    expect((matching.match(/<details\b/g) ?? []).length).toBe(1);
    expect(matching).toContain("<summary");
    expect(matching).toContain("OWN-OLD");
    expect(matching).toContain("Tarihi Bisküvi");
    expect(matching).toContain("2 adet");
    expect(matching).toContain("KDV hariç");
    expect(matching).toContain("17,00");
    expect(matching).not.toContain("Güncel ürün adı");
    expect(matching).not.toContain("77,00");
    expect(matching).not.toContain("FOREIGN-SECRET");
    expect(matching).toContain("Sayfa 1 / 1");

    const searchByInvoice = await render({ q: "own-old" });
    expect(searchByInvoice).toContain("Tarihi Bisküvi");
    const filtered = await render({ q: "Yerel", from: "2026-12-10", to: "2026-12-10", page: "2" });
    expect(filtered).toContain("Sayfa 2 / 2");
    expect(filtered).toContain("q=Yerel&amp;from=2026-12-10&amp;to=2026-12-10#purchase-history");
    expect(filtered).not.toContain("OWN-OLD");
    expect((filtered.match(/<details\b/g) ?? []).length).toBe(1);
    expect(await render({ q: "LEGACY-DATE", from: "2026-12-10", to: "2026-12-10" })).toContain("Tarihi Süt");
    expect(await render({ q: "FOREIGN-SECRET" })).toContain("Aramaya uygun alış faturası bulunamadı.");
  });
});
