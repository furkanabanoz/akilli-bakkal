import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import "./safety";
import { renderToStaticMarkup } from "react-dom/server";

const authState = vi.hoisted(() => ({ session: undefined as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => authState.session) }));
vi.mock("next/navigation", () => ({ redirect: (url: string): never => { throw new Error("NEXT_REDIRECT:" + url); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { loadCustomerGrowth, loadCustomerPreferences } from "@/lib/customer-growth";
import GrowthPage from "@/app/(workspace)/customers/growth/page";
import { assignCustomerGroup } from "@/app/(workspace)/customers/growth/actions";

const now = new Date("2026-12-30T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
const request = { segment: "all" as const, query: "", page: 1 };

async function fixture() {
  const store = await prisma.store.create({ data: { name: randomUUID() } });
  const user = await prisma.user.create({ data: { storeId: store.id, name: "Test", email: randomUUID() + "@growth.invalid", passwordHash: "test-only", role: "OWNER", emailVerified: true } });
  const product = await prisma.product.create({ data: { storeId: store.id, name: "Süt", purchasePrice: "5", salePrice: "10", vatRate: "1", minStock: "0" } });
  const customer = (name: string, active = true) => prisma.customer.create({ data: { storeId: store.id, name, active } });
  const sale = (customerId: string, days: number, status: "COMPLETED" | "PARTIALLY_RETURNED" | "RETURNED" | "VOIDED" = "COMPLETED") => prisma.sale.create({ data: {
    storeId: store.id, userId: user.id, customerId, createdAt: ago(days), paymentMethod: "CASH", status, total: "20", subtotal: "20",
    items: { create: { productId: product.id, productName: product.name, quantity: "2", unitPrice: "10", lineTotal: "20" } },
  }, include: { items: true } });
  return { store, user, customer, sale, product };
}
function signIn(user: { id: string; storeId: string; authVersion: number }) {
  authState.session = { user: { id: user.id, storeId: user.storeId, authVersion: user.authVersion } };
}
function groupForm(group: string, ids: string[]) {
  const form = new FormData(); form.set("group", group); ids.forEach(id => form.append("customerId", id)); return form;
}

describe("Customer growth: real PostgreSQL", () => {
  afterAll(() => prisma.$disconnect());
  it("uses retained receipts, refunds, exact windows, scoped preferences and clamped pagination", async () => {
    const own = await fixture(), foreign = await fixture();
    const [regular, fresh, cooling, inactive, none, archived, other] = await Promise.all([
      own.customer("Düzenli"), own.customer("Yeni"), own.customer("Geri"), own.customer("Eski"),
      own.customer("Boş"), own.customer("Arşiv", false), foreign.customer("Yabancı"),
    ]);
    await own.sale(regular.id, 1); await own.sale(regular.id, 30);
    const partial = await own.sale(regular.id, 90, "PARTIALLY_RETURNED");
    await prisma.saleReturn.create({ data: { storeId: own.store.id, userId: own.user.id, saleId: partial.id, type: "RETURN", method: "CASH", total: "10", createdAt: ago(2), items: { create: { saleItemId: partial.items[0].id, productName: own.product.name, quantity: "1", lineTotal: "10" } } } });
    await own.sale(fresh.id, 30); await own.sale(cooling.id, 31); await own.sale(inactive.id, 91);
    await own.sale(none.id, 2, "VOIDED"); await own.sale(none.id, 1, "RETURNED");
    await own.sale(archived.id, 1); await foreign.sale(other.id, 1);
    const all = await loadCustomerGrowth(own.store.id, request, now);
    expect(all.counts).toEqual({ all: 5, regular: 1, new: 1, occasional: 0, cooling: 1, inactive: 1, none: 1 });
    expect(all.rows.find(row => row.id === regular.id)?.net90.toString()).toBe("50");
    expect(all.rows.find(row => row.id === regular.id)?.receipts90).toBe(3);
    expect(all.rows.find(row => row.id === none.id)?.lastPurchase).toBeNull();
    expect((await loadCustomerGrowth(own.store.id, { ...request, segment: "regular", page: 99 }, now)).page).toBe(1);
    expect((await loadCustomerGrowth(own.store.id, { ...request, query: "Yabancı" }, now)).rows).toEqual([]);
    expect(await loadCustomerPreferences(own.store.id, other.id, now)).toEqual([]);
    expect(await loadCustomerPreferences(own.store.id, regular.id, now)).toEqual([{ id: own.product.id, name: "Süt", receipts: 3 }]);
    signIn(own.user);
    const markup = renderToStaticMarkup(await GrowthPage({ searchParams: Promise.resolve({ customer: regular.id }) }));
    expect(markup).toContain("Müşteri büyüme merkezi");
    expect(markup).toContain("Düzenli · Ürün tercihleri");
    expect(markup).not.toContain("Yabancı");
    const denied = renderToStaticMarkup(await GrowthPage({ searchParams: Promise.resolve({ customer: other.id }) }));
    expect(denied).toContain("Müşteri bulunamadı");
    expect(denied).not.toContain("Yabancı");
  });
  it("only groups explicitly chosen active local customers and rolls back a mixed selection", async () => {
    const own = await fixture(), foreign = await fixture();
    const [a, b, outsider] = await Promise.all([own.customer("A"), own.customer("B"), foreign.customer("C")]);
    signIn(own.user);
    await expect(assignCustomerGroup(groupForm("VIP", [a.id, outsider.id]))).rejects.toThrow("error=conflict");
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: a.id } })).customerGroup).toBeNull();
    await expect(assignCustomerGroup(groupForm("VIP", [a.id]))).rejects.toThrow("saved=1");
    await expect(assignCustomerGroup(groupForm("Other", [a.id, b.id]))).rejects.toThrow("error=conflict");
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: a.id } })).customerGroup).toBe("VIP");
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: b.id } })).customerGroup).toBeNull();
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: outsider.id } })).customerGroup).toBeNull();
    expect(await prisma.auditEvent.count({ where: { storeId: own.store.id, action: "CUSTOMER_GROUP_ASSIGNED" } })).toBe(1);
    const cashier = await prisma.user.create({ data: { storeId: own.store.id, name: "Cashier", email: randomUUID()+"@growth.invalid", passwordHash: "test", role: "CASHIER", emailVerified: true } });
    signIn(cashier);
    await expect(assignCustomerGroup(groupForm("No", [b.id]))).rejects.toThrow("NEXT_REDIRECT:/");
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: b.id } })).customerGroup).toBeNull();
  });
});
