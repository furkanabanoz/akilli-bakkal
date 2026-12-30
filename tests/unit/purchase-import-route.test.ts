import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ session: vi.fn(), user: vi.fn(), products: vi.fn(), limit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ getServerSession: mock.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mock.user }, product: { findMany: mock.products } } }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: mock.limit }));

import { POST } from "@/app/api/purchases/products/search/route";
const body = (rows: unknown) => new Request("https://example.test/api/purchases/products/search", { method:"POST", body: JSON.stringify(rows), headers: { "content-type": "application/json" } });
const tenant = { id: "owner", storeId: "store1", role: "OWNER", active: true, emailVerified: true, authVersion: 1 };

beforeEach(() => {
  vi.clearAllMocks();
  mock.session.mockResolvedValue({ user: { id: tenant.id, storeId: tenant.storeId, authVersion: tenant.authVersion } });
  mock.user.mockResolvedValue(tenant);
  mock.limit.mockResolvedValue({ allowed: true });
  mock.products.mockResolvedValue([]);
});
describe("bulk purchase invoice matches", () => {
  it("fails closed for cashier, mismatched tenant or revoked session", async () => {
    for (const patch of [{ role: "CASHIER" }, { storeId: "foreign" }, { authVersion: 2 }]) {
      mock.user.mockResolvedValue({ ...tenant, ...patch });
      expect((await POST(body([{ name: "Süt", barcode: "" }]))).status).toBe(401);
    }
    expect(mock.products).not.toHaveBeenCalled();
  });
  it("scopes catalog and only exactly matches supplied barcode, including packages", async () => {
    const pack = { id: "pack", name: "Koli", baseQuantity: 12, baseUnitSnapshot: "PIECE" };
    const product = { id: "p", name: "Süt", unit: "PIECE", purchasePrice: 10, packages: [pack], barcodes: [
      { barcode: "001", package: { id:"pack", active: true, storeId:"store1", productId:"p", baseUnitSnapshot:"PIECE" } },
    ] };
    mock.products.mockResolvedValue([product]);
    const response = await POST(body([{ name:"Süt", barcode:"001" }, { name:"Süt", barcode:"002" }, { name:"Süt", barcode:"" }]));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ matches: [{ product: { id:"p" }, packageId:"pack" }, null, { product: { id:"p" } }] });
    expect(mock.products).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ storeId: "store1", active: true }) }));
  });
  it("blocks duplicates rather than guessing, oversized inputs and excessive candidates", async () => {
    const product = { id:"p", name:"Süt", unit:"PIECE", purchasePrice:10, packages:[], barcodes:[] };
    mock.products.mockResolvedValue([product, { ...product, id:"p2" }]);
    expect(await (await POST(body([{ name:"Süt", barcode:"" }]))).json()).toEqual({ matches:[null] });
    expect((await POST(body(Array.from({ length:101 }, () => ({ name:"Süt", barcode:"" }))))).status).toBe(400);
    mock.products.mockResolvedValue(Array(501).fill(product));
    expect((await POST(body([{ name:"Süt", barcode:"" }]))).status).toBe(422);
  });
});
