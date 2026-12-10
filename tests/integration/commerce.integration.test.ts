import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReactElement, ReactNode } from "react";
import { Client } from "pg";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const authState = vi.hoisted(() => ({ session: undefined as unknown }));
const accessState = vi.hoisted(() => ({ token: "" }));

vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({
  getServerSession: vi.fn(async () => authState.session),
}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "workspace-access" && accessState.token
        ? { value: accessState.token }
        : undefined,
    set: (_name: string, value: string) => {
      accessState.token = value;
    },
    delete: () => {
      accessState.token = "";
    },
  })),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (destination: string): never => {
    throw new Error(`NEXT_REDIRECT:${destination}`);
  },
}));

import { prisma } from "@/lib/prisma";
import { consumeRateLimit } from "@/lib/rate-limit";
import {
  createWorkspaceAccessToken,
  verifyWorkspaceAccessToken,
} from "@/lib/workspace-access";
import SalesHistoryPage from "@/app/(workspace)/sales/history/page";
import CustomerAccountPage from "@/app/(workspace)/customers/[id]/page";
import SupplierDetailPage from "@/app/(workspace)/suppliers/[id]/page";
import {
  cancelSale,
  completeSale,
  returnSale,
} from "@/app/(workspace)/sales/actions";
import {
  archiveExpenseCategory,
  createExpenseCategory,
  closeCashSession,
  openCashSession,
  recordCashAdjustment,
  recordExpense,
  restoreExpenseCategory,
} from "@/app/(workspace)/cash/actions";
import { createPurchase } from "@/app/(workspace)/purchases/actions";
import { recordCustomerPayment } from "@/app/(workspace)/customers/actions";
import { recordSupplierPayment } from "@/app/(workspace)/suppliers/actions";
import HomePage from "@/app/(workspace)/page";
import { GET as searchCustomers } from "@/app/api/customers/search/route";
import { GET as searchProducts } from "@/app/api/products/search/route";
import { GET as exportReports } from "@/app/(workspace)/reports/export/route";
import ReportsPage from "@/app/(workspace)/reports/page";

type TestUser = {
  id: string;
  storeId: string;
  authVersion: number;
};

type ReportDashboardTestProps = {
  from: string;
  to: string;
  sales: { id: string; total: number }[];
  summary: {
    salesCount: number;
    grossSales: number;
    netRevenue: number;
    grossProfit: number;
    expenses: number;
    netProfit: number;
  };
  payments: { method: string; amount: number; count: number }[];
};

let fixtureNumber = 0;

function formData(values: Record<string, string | string[]>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value)) {
      for (const item of value) data.append(key, item);
    } else {
      data.set(key, value);
    }
  }
  return data;
}

function signIn(user: TestUser, authVersion = user.authVersion) {
  authState.session = {
    user: { id: user.id, authVersion },
  };
  accessState.token = createWorkspaceAccessToken(user.id, authVersion);
}

async function expectRedirect(
  action: Promise<unknown>,
  destination: string | RegExp,
) {
  await expect(action).rejects.toThrow(
    typeof destination === "string"
      ? `NEXT_REDIRECT:${destination}`
      : destination,
  );
}

async function createFixture() {
  fixtureNumber += 1;
  const suffix = `${fixtureNumber}-${randomUUID().slice(0, 8)}`;
  const store = await prisma.store.create({
    data: { name: `Integration store ${suffix}` },
  });
  const owner = await prisma.user.create({
    data: {
      name: "Integration owner",
      email: `owner-${suffix}@integration.invalid`,
      passwordHash: "not-used-by-integration-tests",
      role: "OWNER",
      storeId: store.id,
    },
  });
  const manager = await prisma.user.create({
    data: {
      name: "Integration manager",
      email: `manager-${suffix}@integration.invalid`,
      passwordHash: "not-used-by-integration-tests",
      role: "MANAGER",
      storeId: store.id,
    },
  });
  const cashier = await prisma.user.create({
    data: {
      name: "Integration cashier",
      email: `cashier-${suffix}@integration.invalid`,
      passwordHash: "not-used-by-integration-tests",
      role: "CASHIER",
      storeId: store.id,
    },
  });
  const product = await prisma.product.create({
    data: {
      name: `Integration product ${suffix}`,
      purchasePrice: "7.00",
      salePrice: "12.50",
      vatRate: "20.00",
      minStock: "1.000",
      storeId: store.id,
      inventory: {
        create: {
          storeId: store.id,
          quantity: "10.000",
        },
      },
    },
  });
  const customer = await prisma.customer.create({
    data: {
      storeId: store.id,
      name: `Integration customer ${suffix}`,
    },
  });
  const supplier = await prisma.supplier.create({
    data: {
      storeId: store.id,
      name: `Integration supplier ${suffix}`,
    },
  });

  return { store, owner, manager, cashier, product, customer, supplier };
}

function reportDashboardProps(page: ReactElement): ReportDashboardTestProps {
  const root = (
    page.props as {
      children: ReactElement<{ children: ReactNode[] }>;
    }
  ).children;
  const children = root.props.children;
  const dashboard = children[2] as ReactElement<ReportDashboardTestProps>;
  return dashboard.props;
}

function textContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join("");
  if (node !== null && typeof node === "object" && "props" in node) {
    return textContent(
      (node as ReactElement<{ children?: ReactNode }>).props.children,
    );
  }
  return "";
}

function countNodesWithAriaLabel(node: ReactNode, label: string): number {
  if (Array.isArray(node)) {
    return node.reduce(
      (count, child) => count + countNodesWithAriaLabel(child, label),
      0,
    );
  }
  if (node === null || typeof node !== "object" || !("props" in node)) {
    return 0;
  }
  const element = node as ReactElement<{
    "aria-label"?: string;
    children?: ReactNode;
  }>;
  return (
    Number(element.props["aria-label"] === label) +
    countNodesWithAriaLabel(element.props.children, label)
  );
}

async function openTill(user: TestUser, openingAmount = "100.00") {
  signIn(user);
  await expectRedirect(
    openCashSession(formData({ openingAmount })),
    "/cash?opened=1",
  );
  const session = await prisma.cashSession.findFirst({
    where: { storeId: user.storeId, closedAt: null },
  });
  expect(session).not.toBeNull();
  return session!;
}

beforeAll(async () => {
  await prisma.$connect();
});

afterAll(async () => {
  authState.session = undefined;
  await prisma.$disconnect();
});

describe("migration compatibility", () => {
  it("migration compatibility preserves synthetic legacy records", async () => {
    const adminUrl = new URL(process.env.DATABASE_URL!);
    const admin = new Client({ connectionString: adminUrl.toString() });
    let adminConnected = false;

    try {
      await admin.connect();
      adminConnected = true;

      const migrationRoot = join(process.cwd(), "prisma", "migrations");
      const migrations = (await readdir(migrationRoot, {
        withFileTypes: true,
      }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      const featureStart = migrations.indexOf(
        "20261210001800_add_user_auth_version",
      );
      expect(featureStart).toBeGreaterThan(0);

      for (const migrationName of migrations.slice(0, featureStart)) {
        const sql = await readFile(
          join(migrationRoot, migrationName, "migration.sql"),
          "utf8",
        );
        await admin.query(sql);
      }

      await admin.query(`
        INSERT INTO "Store" ("id", "name", "updatedAt")
        VALUES ('legacy_store', 'Legacy shop', NOW());
        INSERT INTO "User" ("id", "name", "email", "passwordHash", "role", "storeId", "updatedAt")
        VALUES ('legacy_user', 'Legacy owner', 'legacy@integration.invalid', 'not-used', 'OWNER', 'legacy_store', NOW());
        INSERT INTO "Product" ("id", "name", "purchasePrice", "salePrice", "vatRate", "minStock", "storeId", "updatedAt")
        VALUES ('legacy_product', 'Legacy product', 7.00, 12.50, 20.00, 1.000, 'legacy_store', NOW());
        INSERT INTO "Inventory" ("id", "productId", "storeId", "quantity", "updatedAt")
        VALUES ('legacy_inventory', 'legacy_product', 'legacy_store', 10.000, NOW());
        INSERT INTO "Sale" ("id", "storeId", "userId", "paymentMethod", "total")
        VALUES ('legacy_sale', 'legacy_store', 'legacy_user', 'CASH', 12.50);
        INSERT INTO "SaleItem" ("id", "saleId", "productId", "productName", "quantity", "unitPrice", "unitCost", "unit", "vatRate", "lineTotal")
        VALUES ('legacy_sale_item', 'legacy_sale', 'legacy_product', 'Legacy product', 1.000, 12.50, 7.00, 'PIECE', 20.00, 12.50);
      `);

      for (const migrationName of migrations.slice(featureStart)) {
        const sql = await readFile(
          join(migrationRoot, migrationName, "migration.sql"),
          "utf8",
        );
        await admin.query(sql);
      }

      const legacyRows = await admin.query<{
        authVersion: number;
        emailVerified: boolean;
        quantity: string;
        total: string;
        subtotal: string;
        status: string;
        idempotencyKey: string | null;
        unit: string;
      }>(`
        SELECT
          u."authVersion",
          u."emailVerified",
          i."quantity"::TEXT AS "quantity",
          s."total"::TEXT AS "total",
          s."subtotal"::TEXT AS "subtotal",
          s."status"::TEXT AS "status",
          s."idempotencyKey",
          p."unit"::TEXT AS "unit"
        FROM "User" u
        JOIN "Inventory" i ON i."storeId" = u."storeId"
        JOIN "Sale" s ON s."userId" = u."id"
        JOIN "Product" p ON p."storeId" = u."storeId"
        WHERE u."id" = 'legacy_user'
          AND s."id" = 'legacy_sale'
      `);

      expect(legacyRows.rowCount).toBe(1);
      expect(legacyRows.rows[0]).toMatchObject({
        authVersion: 0,
        emailVerified: true,
        quantity: "10.000",
        total: "12.50",
        subtotal: "12.50",
        status: "COMPLETED",
        idempotencyKey: null,
        unit: "PIECE",
      });
      const newColumns = await admin.query<{ count: string }>(`
        SELECT COUNT(*)::TEXT AS count
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (
            (table_name = 'SaleReturnItem' AND column_name = 'inventoryId')
            OR (table_name = 'CustomerLedgerEntry' AND column_name = 'idempotencyKey')
            OR (table_name = 'CustomerLedgerEntry' AND column_name = 'requestFingerprint')
          )
      `);
      expect(newColumns.rows[0]?.count).toBe("3");
    } finally {
      if (adminConnected) await admin.end();
    }
  });
});

describe("PostgreSQL commerce workflows", () => {
  it("requires a valid five-minute grant for protected workspace actions", async () => {
    const data = await createFixture();
    signIn(data.owner);
    accessState.token = "";

    await expectRedirect(
      createExpenseCategory(formData({ name: "Locked category" })),
      "/unlock?next=%2Fcash",
    );
    const token = createWorkspaceAccessToken(
      data.owner.id,
      data.owner.authVersion,
      1000,
    );
    expect(
      verifyWorkspaceAccessToken(
        token,
        data.owner.id,
        data.owner.authVersion,
        1001,
      ),
    ).toBe(true);
    expect(
      verifyWorkspaceAccessToken(
        token,
        data.owner.id,
        data.owner.authVersion + 1,
        1001,
      ),
    ).toBe(false);
    expect(
      verifyWorkspaceAccessToken(
        token,
        "another-user",
        data.owner.authVersion,
        1001,
      ),
    ).toBe(false);
    expect(
      verifyWorkspaceAccessToken(
        token,
        data.owner.id,
        data.owner.authVersion,
        1300,
      ),
    ).toBe(false);
  });

  it("renders store-scoped dashboard metrics and limits cashier finance data", async () => {
    const data = await createFixture();
    const otherStore = await createFixture();
    await openTill(data.owner);
    signIn(data.cashier);

    const sale = await completeSale(
      randomUUID(),
      [{ productId: data.product.id, quantity: 2 }],
      "CASH",
      undefined,
      "0",
      "30.00",
    );
    expect(sale).toMatchObject({ success: true, total: "25.00" });

    signIn(data.owner);
    const ownerDashboard = textContent(await HomePage());
    expect(ownerDashboard).toContain("Bugünkü net satış");
    expect(ownerDashboard).toContain("Brüt kâr");
    expect(ownerDashboard).toContain("25,00");
    expect(ownerDashboard).toContain("11,00");
    expect(ownerDashboard).not.toContain(otherStore.product.name);

    signIn(data.cashier);
    const cashierDashboard = textContent(await HomePage());
    expect(cashierDashboard).toContain("Bugünkü satışlarım");
    expect(cashierDashboard).not.toContain("Bugünkü net satış");
    expect(cashierDashboard).not.toContain("Müşteri alacakları");
  });

  it("records cash, card, and credit sales with exact stock, change, and ledger totals", async () => {
    const data = await createFixture();
    await openTill(data.owner);
    signIn(data.cashier);

    const cashSale = await completeSale(
      randomUUID(),
      [{ productId: data.product.id, quantity: 2 }],
      "CASH",
      undefined,
      "0",
      "30.00",
    );
    expect(cashSale).toMatchObject({
      success: true,
      total: "25.00",
      changeDue: "5.00",
    });

    const cardSale = await completeSale(
      randomUUID(),
      [{ productId: data.product.id, quantity: 1 }],
      "CARD",
      undefined,
      "2.50",
    );
    expect(cardSale).toMatchObject({
      success: true,
      total: "10.00",
      discountTotal: "2.50",
    });

    const creditSale = await completeSale(
      randomUUID(),
      [{ productId: data.product.id, quantity: 1 }],
      "CREDIT",
      data.customer.id,
    );
    expect(creditSale).toMatchObject({ success: true, total: "12.50" });

    signIn(data.owner);
    await expectRedirect(
      recordCustomerPayment(
        formData({
          customerId: data.customer.id,
          amount: "5.00",
          method: "CASH",
          note: "Partial collection",
          idempotencyKey: randomUUID(),
        }),
      ),
      `/customers/${data.customer.id}?payment=1`,
    );
    await expectRedirect(
      recordCustomerPayment(
        formData({
          customerId: data.customer.id,
          amount: "7.50",
          method: "CARD",
          note: "Final collection",
          idempotencyKey: randomUUID(),
        }),
      ),
      `/customers/${data.customer.id}?payment=1`,
    );

    const stock = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });
    const customer = await prisma.customer.findUniqueOrThrow({
      where: { id: data.customer.id },
    });
    const sales = await prisma.sale.findMany({
      where: { storeId: data.store.id },
      include: { items: true },
    });
    const cardSaleRecord = sales.find(
      (sale) => sale.paymentMethod === "CARD",
    );
    const cashMovements = await prisma.cashMovement.findMany({
      where: { storeId: data.store.id },
    });

    expect(stock.quantity.toFixed(3)).toBe("6.000");
    expect(customer.balance.toFixed(2)).toBe("0.00");
    expect(sales).toHaveLength(3);
    expect(cardSaleRecord?.items[0].lineTotal.toFixed(2)).toBe("10.00");
    expect(cashMovements).toHaveLength(4);
    expect(
      cashMovements.find((movement) => movement.method === "CASH")?.amount.toFixed(2),
    ).toBe("25.00");
    expect(
      cashMovements.find((movement) => movement.method === "CARD")?.amount.toFixed(2),
    ).toBe("10.00");

    const customerAccount = textContent(
      await CustomerAccountPage({
        params: Promise.resolve({ id: data.customer.id }),
        searchParams: Promise.resolve({}),
      }),
    );
    expect(customerAccount).toContain("Toplam veresiye satış");
    expect(customerAccount).toContain("Toplam tahsilat");
    expect(customerAccount).toContain("Kalan bakiye");
    expect(customerAccount).toContain("12,50");
  });

  it("allocates mixed tenders and proportionally reverses refunds and cancellations", async () => {
    const data = await createFixture();
    await openTill(data.owner);
    signIn(data.cashier);

    const invalidSale = await completeSale(
      randomUUID(),
      [{ productId: data.product.id, quantity: 2 }],
      "MIXED",
      data.customer.id,
      "0",
      "7.00",
      [
        { method: "CASH", amount: "5.00" },
        { method: "CARD", amount: "10.00" },
        { method: "CREDIT", amount: "9.99" },
      ],
    );
    expect(invalidSale).toMatchObject({
      success: false,
      error: "Ödeme tutarlarının toplamı satış tutarıyla eşleşmiyor.",
    });

    const idempotencyKey = randomUUID();
    const splits = [
      { method: "CASH" as const, amount: "5.00" },
      { method: "CARD" as const, amount: "10.00" },
      { method: "CREDIT" as const, amount: "10.00" },
    ];
    const sale = await completeSale(
      idempotencyKey,
      [{ productId: data.product.id, quantity: 2 }],
      "MIXED",
      data.customer.id,
      "0",
      "7.00",
      splits,
    );
    expect(sale).toMatchObject({ success: true, total: "25.00", changeDue: "2.00" });
    if (!sale.success) return;

    const retry = await completeSale(
      idempotencyKey,
      [{ productId: data.product.id, quantity: 2 }],
      "MIXED",
      data.customer.id,
      "0",
      "7.00",
      splits,
    );
    expect(retry).toMatchObject({ success: true, saleId: sale.saleId });

    const savedSale = await prisma.sale.findUniqueOrThrow({
      where: { id: sale.saleId },
      include: { payments: true },
    });
    expect(savedSale.paymentMethod).toBe("MIXED");
    expect(
      Object.fromEntries(
        savedSale.payments.map((payment) => [
          payment.method,
          payment.amount.toFixed(2),
        ]),
      ),
    ).toEqual({ CASH: "5.00", CARD: "10.00", CREDIT: "10.00" });
    expect(savedSale.cashReceived?.toFixed(2)).toBe("7.00");
    expect(savedSale.changeDue.toFixed(2)).toBe("2.00");
    expect(
      (await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } }))
        .balance.toFixed(2),
    ).toBe("10.00");

    const saleItem = await prisma.saleItem.findFirstOrThrow({
      where: { saleId: sale.saleId },
    });
    signIn(data.owner);
    await expectRedirect(
      returnSale(
        formData({
          saleId: sale.saleId,
          saleItemId: saleItem.id,
          [`quantity_${saleItem.id}`]: "1",
        }),
      ),
      /NEXT_REDIRECT:\/sales\/history\?reversed=/,
    );

    const partialReturn = await prisma.saleReturn.findFirstOrThrow({
      where: { saleId: sale.saleId },
      include: { payments: true },
    });
    expect(partialReturn.method).toBe("MIXED");
    expect(
      Object.fromEntries(
        partialReturn.payments.map((payment) => [
          payment.method,
          payment.amount.toFixed(2),
        ]),
      ),
    ).toEqual({ CASH: "2.50", CARD: "5.00", CREDIT: "5.00" });
    expect(
      (await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } }))
        .balance.toFixed(2),
    ).toBe("5.00");

    await expectRedirect(
      cancelSale(
        formData({
          saleId: sale.saleId,
          saleItemId: saleItem.id,
          note: "Mixed tender cancellation",
        }),
      ),
      /NEXT_REDIRECT:\/sales\/history\?reversed=/,
    );

    const allReturns = await prisma.saleReturn.findMany({
      where: { saleId: sale.saleId },
      include: { payments: true },
    });
    const cashMovements = await prisma.cashMovement.findMany({
      where: {
        storeId: data.store.id,
        OR: [
          { saleId: sale.saleId },
          { saleReturn: { saleId: sale.saleId } },
        ],
      },
    });
    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });
    const customer = await prisma.customer.findUniqueOrThrow({
      where: { id: data.customer.id },
    });
    expect(allReturns).toHaveLength(2);
    expect(
      cashMovements.reduce(
        (sum, movement) => sum + Number(movement.amount),
        0,
      ),
    ).toBe(0);
    expect(customer.balance.toFixed(2)).toBe("0.00");
    expect(inventory.quantity.toFixed(3)).toBe("10.000");
  });

  it("collects partial and full customer balances exactly once per balance amount", async () => {
    const data = await createFixture();
    await openTill(data.owner);
    signIn(data.owner);

    await prisma.customer.update({
      where: { id: data.customer.id },
      data: { balance: "100.00" },
    });
    const payment = formData({
      customerId: data.customer.id,
      amount: "30.00",
      method: "CASH",
      note: "Integration collection",
      idempotencyKey: "fb2ec4a5-b80d-4c48-b03c-10e88e147ce4",
    });
    const results = await Promise.allSettled([
      recordCustomerPayment(payment),
      recordCustomerPayment(payment),
    ]);

    expect(results.filter((result) => result.status === "rejected")).toHaveLength(2);
    const customer = await prisma.customer.findUniqueOrThrow({
      where: { id: data.customer.id },
    });
    const payments = await prisma.customerLedgerEntry.findMany({
      where: {
        customerId: data.customer.id,
        type: "PAYMENT",
      },
    });
    expect(customer.balance.toFixed(2)).toBe("70.00");
    expect(payments).toHaveLength(1);
    expect(payments[0].amount.toFixed(2)).toBe("-30.00");
  });

  it("returns and cancels sales with matching stock and cash reversals", async () => {
    const data = await createFixture();
    await openTill(data.owner);
    signIn(data.cashier);

    const sale = await completeSale(
      randomUUID(),
      [{ productId: data.product.id, quantity: 2 }],
      "CASH",
      undefined,
      "0",
      "25.00",
    );
    expect(sale.success).toBe(true);
    if (!sale.success) return;

    const item = await prisma.saleItem.findFirstOrThrow({
      where: { saleId: sale.saleId },
    });
    signIn(data.owner);
    await expectRedirect(
      returnSale(
        formData({
          saleId: sale.saleId,
          saleItemId: item.id,
          [`quantity_${item.id}`]: "1",
          method: "CASH",
        }),
      ),
      /NEXT_REDIRECT:\/sales\/history\?reversed=/,
    );

    let updatedSale = await prisma.sale.findUniqueOrThrow({
      where: { id: sale.saleId },
    });
    let inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });
    expect(updatedSale.status).toBe("PARTIALLY_RETURNED");
    expect(inventory.quantity.toFixed(3)).toBe("9.000");

    await expectRedirect(
      cancelSale(
        formData({
          saleId: sale.saleId,
          saleItemId: item.id,
          note: "Integration cancellation",
        }),
      ),
      /NEXT_REDIRECT:\/sales\/history\?reversed=/,
    );

    updatedSale = await prisma.sale.findUniqueOrThrow({
      where: { id: sale.saleId },
    });
    inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });
    const movements = await prisma.cashMovement.findMany({
      where: {
        storeId: data.store.id,
        OR: [
          { saleId: sale.saleId },
          { saleReturn: { saleId: sale.saleId } },
        ],
      },
    });
    expect(updatedSale.status).toBe("VOIDED");
    expect(inventory.quantity.toFixed(3)).toBe("10.000");
    expect(movements.reduce((sum, movement) => sum + Number(movement.amount), 0)).toBe(0);
    expect(
      await prisma.saleReturn.count({ where: { saleId: sale.saleId } }),
    ).toBe(2);
  });

  it("records purchase stock, supplier debt, and cash payment against the payment ledger row", async () => {
    const data = await createFixture();
    await openTill(data.owner);
    signIn(data.manager);

    await expectRedirect(
      createPurchase(
        formData({
          supplierId: data.supplier.id,
          invoiceNumber: "TEST-INVOICE-01",
          method: "CASH",
          paidAmount: "5.00",
          items: JSON.stringify([
            {
              productId: data.product.id,
              quantity: "3",
              unitCost: "4.25",
            },
          ]),
        }),
      ),
      /NEXT_REDIRECT:\/purchases\?created=/,
    );

    const supplier = await prisma.supplier.findUniqueOrThrow({
      where: { id: data.supplier.id },
    });
    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });
    const movement = await prisma.cashMovement.findFirstOrThrow({
      where: { storeId: data.store.id, type: "SUPPLIER_PAYMENT" },
      include: { supplierLedgerEntry: true },
    });

    expect(supplier.balance.toFixed(2)).toBe("7.75");
    expect(inventory.quantity.toFixed(3)).toBe("13.000");
    expect(movement.amount.toFixed(2)).toBe("-5.00");
    expect(movement.supplierLedgerEntry?.type).toBe("PAYMENT");

    await expectRedirect(
      recordSupplierPayment(
        formData({
          supplierId: data.supplier.id,
          amount: "2.75",
          method: "CASH",
          note: "Supplier balance payment",
        }),
      ),
      `/suppliers/${data.supplier.id}?payment=1`,
    );
    const updatedSupplier = await prisma.supplier.findUniqueOrThrow({
      where: { id: data.supplier.id },
    });
    const paymentMovements = await prisma.cashMovement.findMany({
      where: { storeId: data.store.id, type: "SUPPLIER_PAYMENT" },
      include: { supplierLedgerEntry: true },
    });
    expect(updatedSupplier.balance.toFixed(2)).toBe("5.00");
    expect(paymentMovements).toHaveLength(2);
    expect(
      paymentMovements.every(
        (entry) => entry.supplierLedgerEntry?.type === "PAYMENT",
      ),
    ).toBe(true);

    signIn(data.manager);
    const supplierDetail = textContent(
      await SupplierDetailPage({
        params: Promise.resolve({ id: data.supplier.id }),
        searchParams: Promise.resolve({}),
      }),
    );
    expect(supplierDetail).toContain("Toplam alış");
    expect(supplierDetail).toContain("Toplam ödeme");
    expect(supplierDetail).toContain("Kalan borç");
    expect(supplierDetail).toContain(data.product.name);
  });

  it("records expenses and cash adjustments, then closes the till with the expected balance", async () => {
    const data = await createFixture();
    await openTill(data.owner);
    signIn(data.owner);
    await expectRedirect(
      createExpenseCategory(formData({ name: "Test expenses" })),
      "/cash?category=created",
    );
    const category = await prisma.expenseCategory.findFirstOrThrow({
      where: { storeId: data.store.id, name: "Test expenses" },
    });
    await expectRedirect(
      recordExpense(
        formData({
          categoryId: category.id,
          amount: "10.00",
          method: "CASH",
          note: "Test expense",
        }),
      ),
      "/cash?expense=created",
    );
    await expectRedirect(
      archiveExpenseCategory(formData({ categoryId: category.id })),
      "/cash?category=archived",
    );
    expect(
      await prisma.expense.count({
        where: { storeId: data.store.id, categoryId: category.id },
      }),
    ).toBe(1);
    await expectRedirect(
      restoreExpenseCategory(formData({ categoryId: category.id })),
      "/cash?category=restored",
    );
    expect(
      await prisma.expenseCategory.findUniqueOrThrow({
        where: { id: category.id },
      }),
    ).toMatchObject({ active: true });
    await expectRedirect(
      recordCashAdjustment(
        formData({
          amount: "5.00",
          type: "MANUAL_IN",
          note: "Test cash adjustment",
        }),
      ),
      "/cash?movement=created",
    );
    const session = await prisma.cashSession.findFirstOrThrow({
      where: { storeId: data.store.id, closedAt: null },
    });
    await expectRedirect(
      closeCashSession(
        formData({ sessionId: session.id, countedAmount: "95.00" }),
      ),
      "/cash?closed=1",
    );

    const closed = await prisma.cashSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    expect(closed.expectedAmount?.toFixed(2)).toBe("95.00");
    expect(closed.difference?.toFixed(2)).toBe("0.00");
    expect(closed.closedAt).not.toBeNull();
  });

  it("stores a concurrent retry of the same sale only once", async () => {
    const data = await createFixture();
    await openTill(data.owner);
    signIn(data.cashier);
    const key = randomUUID();
    const results = await Promise.all([
      completeSale(
        key,
        [{ productId: data.product.id, quantity: 1 }],
        "CASH",
        undefined,
        "0",
        "12.50",
      ),
      completeSale(
        key,
        [{ productId: data.product.id, quantity: 1 }],
        "CASH",
        undefined,
        "0",
        "12.50",
      ),
    ]);

    expect(results[0].success).toBe(true);
    expect(results[1].success).toBe(true);
    if (!results[0].success || !results[1].success) return;
    expect(results[0].saleId).toBe(results[1].saleId);
    expect(await prisma.sale.count({ where: { storeId: data.store.id } })).toBe(1);
    expect(
      (await prisma.inventory.findUniqueOrThrow({
        where: { productId: data.product.id },
      })).quantity.toFixed(3),
    ).toBe("9.000");
    expect(await prisma.cashMovement.count({ where: { storeId: data.store.id } })).toBe(1);
  });

  it("rolls back a sale on insufficient stock or missing cash session", async () => {
    const insufficient = await createFixture();
    await openTill(insufficient.owner);
    signIn(insufficient.cashier);
    const insufficientResult = await completeSale(
      randomUUID(),
      [{ productId: insufficient.product.id, quantity: 11 }],
      "CASH",
      undefined,
      "0",
      "200.00",
    );
    expect(insufficientResult).toMatchObject({ success: false });
    expect(await prisma.sale.count({ where: { storeId: insufficient.store.id } })).toBe(0);
    expect(
      (await prisma.inventory.findUniqueOrThrow({
        where: { productId: insufficient.product.id },
      })).quantity.toFixed(3),
    ).toBe("10.000");

    const noTill = await createFixture();
    signIn(noTill.owner);
    const noTillResult = await completeSale(
      randomUUID(),
      [{ productId: noTill.product.id, quantity: 1 }],
      "CASH",
      undefined,
      "0",
      "12.50",
    );
    expect(noTillResult).toMatchObject({
      success: false,
      error: "Satış almadan önce kasa oturumu açın.",
    });
    expect(await prisma.sale.count({ where: { storeId: noTill.store.id } })).toBe(0);
    expect(
      (await prisma.inventory.findUniqueOrThrow({
        where: { productId: noTill.product.id },
      })).quantity.toFixed(3),
    ).toBe("10.000");
  });

  it("isolates customer search and CSV exports between two stores", async () => {
    const storeA = await createFixture();
    const storeB = await createFixture();
    await openTill(storeA.owner);
    await openTill(storeB.owner);
    signIn(storeA.owner);

    const saleA = await completeSale(
      randomUUID(),
      [{ productId: storeA.product.id, quantity: 1 }],
      "CASH",
      undefined,
      "0",
      "12.50",
    );
    signIn(storeB.owner);
    const saleB = await completeSale(
      randomUUID(),
      [{ productId: storeB.product.id, quantity: 1 }],
      "CASH",
      undefined,
      "0",
      "12.50",
    );
    expect(saleA.success && saleB.success).toBe(true);
    if (!saleA.success || !saleB.success) return;

    signIn(storeA.owner);
    const searchResponse = await searchCustomers(
      new Request("http://localhost/api/customers/search?q=Integration"),
    );
    const searchBody = (await searchResponse.json()) as {
      customers: { id: string; name: string }[];
    };
    expect(searchBody.customers.map((customer) => customer.id)).toContain(
      storeA.customer.id,
    );
    expect(searchBody.customers.map((customer) => customer.id)).not.toContain(
      storeB.customer.id,
    );

    const productSearchResponse = await searchProducts(
      new Request("http://localhost/api/products/search?q=Integration"),
    );
    const productSearchBody = (await productSearchResponse.json()) as {
      products: { id: string; name: string }[];
    };
    expect(productSearchBody.products.map((product) => product.id)).toContain(
      storeA.product.id,
    );
    expect(productSearchBody.products.map((product) => product.id)).not.toContain(
      storeB.product.id,
    );

    const saleARecord = await prisma.sale.findUniqueOrThrow({
      where: { id: saleA.saleId },
      select: { createdAt: true },
    });
    const saleDate = saleARecord.createdAt.toISOString().slice(0, 10);
    const exportResponse = await exportReports(
      new Request(
        `http://localhost/reports/export?type=activity&from=${saleDate}&to=${saleDate}`,
      ),
    );
    const csv = await exportResponse.text();
    expect(exportResponse.status).toBe(200);
    expect(csv).toContain(saleA.saleId);
    expect(csv).not.toContain(saleB.saleId);

    const productExport = await exportReports(
      new Request(
        `http://localhost/reports/export?type=products&from=${saleDate}&to=${saleDate}`,
      ),
    );
    const productCsv = await productExport.text();
    expect(productExport.status).toBe(200);
    expect(productCsv).toContain(storeA.product.name);
    expect(productCsv).not.toContain(storeB.product.name);
  });

  it("reports daily and monthly sales and profit totals", async () => {
    const data = await createFixture();
    await openTill(data.owner);
    signIn(data.cashier);
    const cashSale = await completeSale(
      randomUUID(),
      [{ productId: data.product.id, quantity: 1 }],
      "CASH",
      undefined,
      "0",
      "12.50",
    );
    const mixedSale = await completeSale(
      randomUUID(),
      [{ productId: data.product.id, quantity: 1 }],
      "MIXED",
      undefined,
      "0",
      "5.00",
      [
        { method: "CASH", amount: "5.00" },
        { method: "CARD", amount: "7.50" },
      ],
    );
    expect(cashSale.success).toBe(true);
    expect(mixedSale.success).toBe(true);
    if (!cashSale.success || !mixedSale.success) return;

    signIn(data.owner);
    const today = new Date().toISOString().slice(0, 10);
    const monthStart = `${today.slice(0, 7)}-01`;
    const daily = reportDashboardProps(
      await ReportsPage({
        searchParams: Promise.resolve({ from: today, to: today }),
      }),
    );
    const monthly = reportDashboardProps(
      await ReportsPage({
        searchParams: Promise.resolve({ from: monthStart, to: today }),
      }),
    );

    for (const report of [daily, monthly]) {
      expect(report.sales.map((item) => item.id)).toEqual(
        expect.arrayContaining([cashSale.saleId, mixedSale.saleId]),
      );
      expect(report.summary).toMatchObject({
        salesCount: 2,
        grossSales: 25,
        netRevenue: 25,
        grossProfit: 11,
        expenses: 0,
        netProfit: 11,
      });
      expect(report.payments).toEqual(
        expect.arrayContaining([
          { method: "CASH", amount: 17.5, count: 2 },
          { method: "CARD", amount: 7.5, count: 1 },
        ]),
      );
    }
    expect(monthly.from).toBe(monthStart);
    expect(monthly.to).toBe(today);

    const salesHistory = await SalesHistoryPage({
      searchParams: Promise.resolve({}),
    });
    expect(
      countNodesWithAriaLabel(
        salesHistory,
        "Satış geçmişi sayfaları",
      ),
    ).toBe(1);
  });

  it("blocks cashiers, inactive users, and stale sessions from protected actions", async () => {
    const data = await createFixture();
    signIn(data.cashier);
    await expectRedirect(
      createExpenseCategory(formData({ name: "Forbidden category" })),
      "/",
    );
    expect(
      await prisma.expenseCategory.count({ where: { storeId: data.store.id } }),
    ).toBe(0);

    await prisma.user.update({
      where: { id: data.owner.id },
      data: { active: false },
    });
    signIn(data.owner);
    await expectRedirect(
      createExpenseCategory(formData({ name: "Inactive category" })),
      "/login",
    );
    await prisma.user.update({
      where: { id: data.owner.id },
      data: { active: true },
    });

    signIn(data.owner, data.owner.authVersion + 1);
    await expectRedirect(
      createExpenseCategory(formData({ name: "Stale session category" })),
      "/login",
    );
  });

  it("returns unauthorized for stale API sessions and applies the database rate limit", async () => {
    const data = await createFixture();
    signIn(data.owner, data.owner.authVersion + 1);
    const response = await searchCustomers(
      new Request("http://localhost/api/customers/search?q=Test"),
    );
    expect(response.status).toBe(401);

    const subject = `integration-${randomUUID()}`;
    expect((await consumeRateLimit("integration-test", subject, 2, 60_000)).allowed)
      .toBe(true);
    expect((await consumeRateLimit("integration-test", subject, 2, 60_000)).allowed)
      .toBe(true);
    expect((await consumeRateLimit("integration-test", subject, 2, 60_000)).allowed)
      .toBe(false);
  });
});
