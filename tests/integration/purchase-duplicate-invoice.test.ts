import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import "./safety";

const authState = vi.hoisted(() => ({ session: undefined as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => authState.session) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string): never => { throw new Error("NEXT_REDIRECT:" + url); } }));

import { prisma } from "@/lib/prisma";
import { createPurchase } from "@/app/(workspace)/purchases/actions";

describe("Standalone invoice duplicate protection", () => {
  afterAll(() => prisma.$disconnect());
  it("serializes different-key duplicates, preserves exact retry and permits legitimately different dates/suppliers", async () => {
    const store = await prisma.store.create({ data: { name: randomUUID() } });
    const owner = await prisma.user.create({ data: { storeId: store.id, name: "Owner", email: randomUUID()+"@duplicate.invalid", passwordHash: "test", role: "OWNER" } });
    const supplier = await prisma.supplier.create({ data: { storeId: store.id, name: "Supplier" } });
    const otherSupplier = await prisma.supplier.create({ data: { storeId: store.id, name: "Other supplier" } });
    const product = await prisma.product.create({ data: { storeId: store.id, name: "Product", purchasePrice: "5", salePrice: "10", inventory: { create: { storeId: store.id, quantity: "10" } } } });
    authState.session = { user: { id: owner.id, storeId: store.id, authVersion: owner.authVersion } };
    const request = (key: string, number: string, date = "2026-12-29", supplierId = supplier.id) => {
      const form = new FormData();
      for (const [k,v] of Object.entries({ idempotencyKey: key, supplierId, invoiceNumber: number, invoiceDate: date,
        paymentChannel: "BANK_TRANSFER", paidAmount: "0", items: JSON.stringify([{ productId: product.id, quantity: "2", unitCost: "5" }]) })) form.set(k,v);
      return createPurchase(form).then(() => { throw new Error("Missing redirect"); }, (err: Error) => err.message);
    };
    const key1 = randomUUID(), key2 = randomUUID();
    const results = await Promise.all([request(key1, "ABC-123"), request(key2, "abc-123")]);
    expect(results.filter(result => result.includes("/purchases?created="))).toHaveLength(1);
    expect(results.filter(result => result.includes("/purchases?error=existingInvoice"))).toHaveLength(1);
    const winning = results[0].includes("created=") ? 0 : 1;
    expect(await request(winning === 0 ? key1 : key2, winning === 0 ? "ABC-123" : "abc-123")).toBe(results[winning]);
    expect(await prisma.purchase.count({ where: { storeId: store.id } })).toBe(1);
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: product.id } })).quantity.toString()).toBe("12");
    expect(await prisma.stockMovement.count({ where: { storeId: store.id } })).toBe(1);
    expect(await prisma.supplierLedgerEntry.count({ where: { storeId: store.id } })).toBe(1);
    expect((await prisma.supplier.findUniqueOrThrow({ where: { id: supplier.id } })).balance.toString()).toBe("10");
    expect(await request(randomUUID(), "ABC-123", "2026-12-30")).toContain("created=");
    expect(await request(randomUUID(), "ABC-123", "2026-12-29", otherSupplier.id)).toContain("created=");
    expect(await request(randomUUID(), "ABC%123")).toContain("created=");
    expect(await request(randomUUID(), "abc%123")).toContain("error=existingInvoice");
    expect(await prisma.purchase.count({ where: { storeId: store.id } })).toBe(4);
  });
});
