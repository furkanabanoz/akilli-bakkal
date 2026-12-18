import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import SupplierPricesPage from "@/app/(workspace)/products/[id]/supplier-prices/page";
import { afterAll, describe, expect, it, vi } from "vitest";
const authState = vi.hoisted(() => ({ session: undefined as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => authState.session) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string): never => { throw Object.assign(new Error(`NEXT_REDIRECT:${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` }); } }));
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { createProductPackage, setProductPackageActive } from "@/lib/product-packages";
import { createPurchase } from "@/app/(workspace)/purchases/actions";
import { updateProduct } from "@/app/(workspace)/products/[id]/edit/actions";
import { GET as offlineCatalog } from "@/app/api/offline/catalog/route";

const form = (data: Record<string, string>) => { const result = new FormData(); for (const [key, value] of Object.entries(data)) result.set(key, value); return result; };
async function fixture() {
  const store = await prisma.store.create({ data: { name: `Package ${randomUUID()}`, accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  const user = await prisma.user.create({ data: { storeId: store.id, name: "Package owner", email: `${randomUUID()}@package.invalid`, passwordHash: "test-only", role: "OWNER" } });
  const product = await prisma.product.create({ data: { storeId: store.id, name: "Packaged product", salePrice: "10", purchasePrice: "5", inventory: { create: { storeId: store.id, quantity: "0", averageCost: "0", inventoryValue: "0" } }, barcodes: { create: { storeId: store.id, barcode: "BASE001" } } } });
  const supplier = await prisma.supplier.create({ data: { storeId: store.id, name: "Package supplier" } });
  const actor = { storeId: store.id, userId: user.id };
  authState.session = { user: { id: user.id, storeId: store.id, authVersion: user.authVersion } };
  return { store, user, product, supplier, actor };
}
afterAll(async () => { await prisma.$disconnect(); });

describe("PostgreSQL package conversions", () => {
  it("receives a 6-pack for 31 TL exactly once with correct base stock, supplier debt and balanced journal", async () => {
    const data = await fixture();
    const packageId = await createProductPackage(prisma, data.actor, { productId: data.product.id, name: "6-pack", factor: "6", barcode: "PACK006" });
    const idempotencyKey = randomUUID();
    const request = form({ supplierId: data.supplier.id, method: "CASH", paymentChannel: "CASH", paidAmount: "0", idempotencyKey,
      items: JSON.stringify([{ productId: data.product.id, packageId, quantity: "1", unitCost: "31", vatRate: "0", priceIncludesVat: false, discountAmount: "0" }]) });
    await expect(createPurchase(request)).rejects.toThrow("NEXT_REDIRECT:/purchases?created=");
    await setProductPackageActive(prisma, data.actor, { id: packageId, productId: data.product.id, active: false });
    await expect(createPurchase(request)).rejects.toThrow("NEXT_REDIRECT:/purchases?created=");
    const purchases = await prisma.purchase.findMany({ where: { storeId: data.store.id }, include: { items: true } });
    expect(purchases).toHaveLength(1);
    expect(purchases[0].total.toString()).toBe("31");
    expect(purchases[0].items[0]).toMatchObject({ packageId, packageName: "6-pack" });
    expect(purchases[0].items[0].unitCost.toString()).toBe("5.166667");
    expect(purchases[0].items[0].packageUnitCost?.toString()).toBe("31");
    const inventory = await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } });
    expect(inventory.quantity.toString()).toBe("6"); expect(inventory.inventoryValue?.toString()).toBe("31");
    expect((await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } })).balance.toString()).toBe("31");
    const journals = await prisma.journalEntry.findMany({ where: { storeId: data.store.id }, include: { lines: true } });
    expect(journals).toHaveLength(1);
    expect(journals[0].lines.reduce((sum, line) => sum.plus(line.debit).minus(line.credit), new Prisma.Decimal(0)).isZero()).toBe(true);
    expect(await prisma.stockMovement.count({ where: { storeId: data.store.id } })).toBe(1);
    const priceEvents = await prisma.auditEvent.findMany({ where: { storeId: data.store.id, action: `PRODUCT_PRICE:${data.product.id}` } });
    expect(priceEvents).toHaveLength(1);
    expect(JSON.parse(priceEvents[0].details ?? "{}")).toMatchObject({
      previousPurchase: "5.00", nextPurchase: "5.17",
      previousSale: "10.00", nextSale: "10.00", averageCost: "5.166667",
    });
    const comparison = await SupplierPricesPage({ params: Promise.resolve({ id: data.product.id }) });
    expect(renderToStaticMarkup(comparison)).toContain("5,166667 TL");
  });

  it("preserves package barcodes when editing base barcodes and prevents unit reinterpretation and cross-store definitions", async () => {
    const data = await fixture();
    const packageId = await createProductPackage(prisma, data.actor, { productId: data.product.id, name: "24-carton", factor: "24", barcode: "CARTON024" });
    expect(await createProductPackage(prisma, data.actor, { productId: data.product.id, name: "24-carton", factor: "24", barcode: "CARTON024" })).toBe(packageId);
    const request = form({ name: data.product.name, purchasePrice: "5", salePrice: "10", vatRate: "0", minStock: "0", unit: "PIECE", barcodes: "BASE002" });
    await expect(updateProduct(data.product.id, request)).rejects.toThrow("NEXT_REDIRECT:/products?updated=1");
    const pack = await prisma.productPackage.findUniqueOrThrow({ where: { id: packageId }, include: { barcode: true } });
    expect(pack.barcode?.barcode).toBe("CARTON024");
    request.set("unit", "KG");
    await expect(updateProduct(data.product.id, request)).rejects.toThrow("error=package");
    expect((await prisma.product.findUniqueOrThrow({ where: { id: data.product.id } })).unit).toBe("PIECE");
    await expect(createProductPackage(prisma, data.actor, { productId: data.product.id, name: "Reuse base", factor: "6", barcode: "BASE002" })).rejects.toThrow("PACKAGE_BARCODE_CONFLICT");
    const other = await fixture();
    await expect(createProductPackage(prisma, other.actor, { productId: data.product.id, name: "Wrong store", factor: "6", barcode: "" })).rejects.toThrow("PACKAGE_PRODUCT_NOT_FOUND");
    await prisma.user.update({ where: { id: other.user.id }, data: { role: "CASHIER" } });
    await expect(createProductPackage(prisma, other.actor, { productId: other.product.id, name: "Unauthorized", factor: "6", barcode: "" })).rejects.toThrow("PACKAGE_FORBIDDEN");
  });

  it("keeps package codes outside legacy catalog barcodes and archives lookup without deleting history", async () => {
    const data = await fixture();
    const id = await createProductPackage(prisma, data.actor, { productId: data.product.id, name: "Carton 24", factor: "24", barcode: "CARTON024" });
    const firstResponse = await offlineCatalog(); expect(firstResponse.status).toBe(200);
    const first = await firstResponse.json();
    const product = first.products.find((item: { id: string }) => item.id === data.product.id);
    expect(product.barcodes).toEqual(["BASE001"]);
    expect(product.packageBarcodes).toEqual([{ barcode: "CARTON024", packageId: id, name: "Carton 24", baseQuantity: "24", baseUnitSnapshot: "PIECE" }]);
    await setProductPackageActive(prisma, data.actor, { id, productId: data.product.id, active: false });
    const second = await (await offlineCatalog()).json();
    expect(second.products.find((item: { id: string }) => item.id === data.product.id).packageBarcodes).toEqual([]);
    expect(await prisma.productPackage.count({ where: { id } })).toBe(1);
    expect(await prisma.productBarcode.count({ where: { productId: data.product.id } })).toBe(2);
    await prisma.user.update({ where: { id: data.user.id }, data: { role: "CASHIER" } });
    const cashierResponse = await offlineCatalog(); expect(cashierResponse.status).toBe(200);
    const cashierProduct = (await cashierResponse.json()).products.find((item: { id: string }) => item.id === data.product.id);
    expect(cashierProduct).toMatchObject({ purchasePrice: null, averageCost: null, inventoryValue: null });
  });
});
