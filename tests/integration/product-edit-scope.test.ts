import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({ session: undefined as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => authState.session) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string): never => {
    throw Object.assign(new Error(`NEXT_REDIRECT:${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  },
}));

import { prisma } from "@/lib/prisma";
import { updateProduct } from "@/app/(workspace)/products/[id]/edit/actions";

const form = (data: Record<string, string>) => {
  const result = new FormData();
  for (const [key, value] of Object.entries(data)) result.set(key, value);
  return result;
};

async function fixture() {
  const localStore = await prisma.store.create({ data: { name: `Edit scope ${randomUUID()}`, accountingStatus: "LEGACY" } });
  const foreignStore = await prisma.store.create({ data: { name: `Foreign edit scope ${randomUUID()}`, accountingStatus: "LEGACY" } });
  const localCategory = await prisma.category.create({ data: { storeId: localStore.id, name: "Local category" } });
  const foreignCategory = await prisma.category.create({ data: { storeId: foreignStore.id, name: "Foreign category" } });
  const owner = await prisma.user.create({ data: { storeId: localStore.id, name: "Edit owner", email: `${randomUUID()}@edit.invalid`, passwordHash: "test-only", role: "OWNER" } });
  const manager = await prisma.user.create({ data: { storeId: localStore.id, name: "Edit manager", email: `${randomUUID()}@edit.invalid`, passwordHash: "test-only", role: "MANAGER" } });
  const cashier = await prisma.user.create({ data: { storeId: localStore.id, name: "Edit cashier", email: `${randomUUID()}@edit.invalid`, passwordHash: "test-only", role: "CASHIER" } });
  const product = await prisma.product.create({
    data: {
      storeId: localStore.id, categoryId: localCategory.id, name: "Scoped product", purchasePrice: "4", salePrice: "8", vatRate: "10", minStock: "1", active: true,
      inventory: { create: { storeId: localStore.id, quantity: "3.500", averageCost: "4", inventoryValue: "14" } },
      barcodes: { create: { storeId: localStore.id, barcode: `LOCAL-${randomUUID().slice(0, 8)}` } },
    },
  });
  const foreignProduct = await prisma.product.create({
    data: {
      storeId: foreignStore.id, categoryId: foreignCategory.id, name: "Foreign scoped product", purchasePrice: "2", salePrice: "5", vatRate: "10", minStock: "1", active: true,
      inventory: { create: { storeId: foreignStore.id, quantity: "2", averageCost: "2", inventoryValue: "4" } },
      barcodes: { create: { storeId: foreignStore.id, barcode: `FOREIGN-${randomUUID().slice(0, 8)}` } },
    },
  });
  const signIn = (user: { id: string; storeId: string; authVersion: number }) => {
    authState.session = { user: { id: user.id, storeId: user.storeId, authVersion: user.authVersion } };
  };
  signIn(owner);
  return { localStore, foreignStore, localCategory, product, foreignProduct, owner, manager, cashier, signIn };
}

async function state(storeIds: string[]) {
  const result = await prisma.$queryRaw`
    SELECT
      (SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id), '[]'::jsonb) FROM "Product" p WHERE p."storeId" IN (${storeIds[0]}, ${storeIds[1]})) AS products,
      (SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY i.id), '[]'::jsonb) FROM "Inventory" i WHERE i."storeId" IN (${storeIds[0]}, ${storeIds[1]})) AS inventory,
      (SELECT COALESCE(jsonb_agg(to_jsonb(b) ORDER BY b.id), '[]'::jsonb) FROM "ProductBarcode" b WHERE b."storeId" IN (${storeIds[0]}, ${storeIds[1]})) AS barcodes,
      (SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.id), '[]'::jsonb) FROM "AuditEvent" a WHERE a."storeId" IN (${storeIds[0]}, ${storeIds[1]})) AS audits
  `;
  return JSON.parse(JSON.stringify(result));
}

function updateForm(data: { name: string; barcode: string; categoryId: string; purchasePrice?: string; salePrice?: string; vatRate?: string }) {
  return form({
    name: data.name, purchasePrice: data.purchasePrice ?? "4", salePrice: data.salePrice ?? "8", vatRate: data.vatRate ?? "10",
    minStock: "1", unit: "PIECE", categoryId: data.categoryId, barcodes: data.barcode,
    ...(data.purchasePrice || data.salePrice || data.vatRate ? { priceChangeReason: "Scoped edit regression" } : {}),
  });
}

describe("PostgreSQL product edit tenant scope", () => {
  afterAll(async () => { await prisma.$disconnect(); });

  it("rejects foreign and stale POST targets without changing product, inventory, barcode or audit state", async () => {
    const data = await fixture();
    const ids = [data.localStore.id, data.foreignStore.id];
    const beforeForeign = await state(ids);
    await expect(updateProduct(data.foreignProduct.id, updateForm({ name: "Must not edit", barcode: "NO-FOREIGN", categoryId: data.localCategory.id })))
      .rejects.toThrow("NEXT_REDIRECT:/products?error=notfound");
    expect(await state(ids)).toEqual(beforeForeign);

    const beforeStale = await state(ids);
    await expect(updateProduct(randomUUID(), updateForm({ name: "Must not edit", barcode: "NO-STALE", categoryId: data.localCategory.id })))
      .rejects.toThrow("NEXT_REDIRECT:/products?error=notfound");
    expect(await state(ids)).toEqual(beforeStale);
  });

  it("allows owner and manager edits but denies cashier before any write", async () => {
    const data = await fixture();
    const ids = [data.localStore.id, data.foreignStore.id];
    const ownerBarcode = `OWNER-${randomUUID().slice(0, 8)}`;
    data.signIn(data.owner);
    await expect(updateProduct(data.product.id, updateForm({ name: "Owner edit", barcode: ownerBarcode, categoryId: data.localCategory.id })))
      .rejects.toThrow("NEXT_REDIRECT:/products?updated=1");
    expect((await prisma.product.findUniqueOrThrow({ where: { id: data.product.id } })).name).toBe("Owner edit");

    const cashierBefore = await state(ids);
    data.signIn(data.cashier);
    await expect(updateProduct(data.product.id, updateForm({ name: "Cashier must not edit", barcode: "NO-CASHIER", categoryId: data.localCategory.id })))
      .rejects.toThrow("NEXT_REDIRECT:/");
    expect(await state(ids)).toEqual(cashierBefore);

    const managerBarcode = `MANAGER-${randomUUID().slice(0, 8)}`;
    data.signIn(data.manager);
    await expect(updateProduct(data.product.id, updateForm({ name: "Manager edit", barcode: managerBarcode, categoryId: data.localCategory.id, purchasePrice: "6", salePrice: "12", vatRate: "20" })))
      .rejects.toThrow("NEXT_REDIRECT:/products?updated=1");
    expect((await prisma.product.findUniqueOrThrow({ where: { id: data.product.id } })).name).toBe("Manager edit");
    expect((await prisma.auditEvent.findMany({ where: { storeId: data.localStore.id, action: `PRODUCT_PRICE:${data.product.id}`, actorUserId: data.manager.id } }))).toHaveLength(1);
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } })).inventoryValue?.toFixed(2)).toBe("14.00");
    expect(await prisma.productBarcode.count({ where: { productId: data.product.id, barcode: managerBarcode } })).toBe(1);
  });
});
