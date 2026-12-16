
import { ensureDefaultAccountsInTransaction as ensureTestAccounts } from "@/lib/accounting/accounts";
import { createJournalEntry as createTestOpeningJournal } from "@/lib/accounting/journal";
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

vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({
  getServerSession: vi.fn(async () => authState.session),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (destination: string): never => {
    throw new Error(`NEXT_REDIRECT:${destination}`);
  },
}));

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { initializeStockValuation } from "@/lib/accounting/opening-stock";
import { removeStock, setStockCount } from "@/lib/stock";
import { consumeRateLimit } from "@/lib/rate-limit";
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
import { GET as getOfflineCatalog } from "@/app/api/offline/catalog/route";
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
    user: {
      id: user.id,
      storeId: user.storeId,
      authVersion,
    },
  };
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

  it("rolls back valued sale when journal posting fails", async () => {
    const data = await createFixture();

    await prisma.$transaction(async (tx) => {
      await tx.store.update({
        where: { id: data.store.id },
        data: { accountingStatus: "PREPARING" },
      });

      const valuation = await initializeStockValuation(tx, {
        storeId: data.store.id,
        userId: data.owner.id,
        productId: data.product.id,
        expectedQuantity: new Prisma.Decimal("10"),
        unitCost: new Prisma.Decimal("8"),
        note: "Integration opening stock",
      });

      await ensureTestAccounts(tx, data.store.id);

      await createTestOpeningJournal(tx, {
        storeId: data.store.id,
        userId: data.owner.id,
        description: "Test opening balance",
        sourceType: "OPENING_BALANCE",
        sourceId: valuation.movementId,
        idempotencyKey: `TEST_OPENING:${data.product.id}`,
        lines: [
          { accountCode: "153", debit: valuation.inventoryValue },
          { accountCode: "500", credit: valuation.inventoryValue },
        ],
      });

      await tx.store.update({
        where: { id: data.store.id },
        data: {
          accountingStatus: "ACTIVE",
          accountingActivatedAt: new Date(),
        },
      });
    });

    await openTill(data.owner, "0.00");

    // Force journal posting to fail using a test-only inactive account.
    await prisma.chartOfAccount.updateMany({
      where: {
        storeId: data.store.id,
        code: "600",
      },
      data: { isActive: false },
    });

    signIn(data.cashier);

    const result = await completeSale(
      randomUUID(),
      [{ productId: data.product.id, quantity: 2 }],
      "CASH",
      undefined,
      "0",
      "25.00",
    );

    expect(result.success).toBe(false);

    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });

    expect(inventory.quantity.toFixed(3)).toBe("10.000");
    expect(inventory.inventoryValue?.toFixed(2)).toBe("80.00");
    expect(inventory.averageCost?.toFixed(6)).toBe("8.000000");

    expect(await prisma.sale.count({
      where: { storeId: data.store.id },
    })).toBe(0);

    expect(await prisma.stockMovement.count({
      where: {
        storeId: data.store.id,
        type: "SALE",
      },
    })).toBe(0);

    expect(await prisma.cashMovement.count({
      where: {
        storeId: data.store.id,
        saleId: { not: null },
      },
    })).toBe(0);

    expect(await prisma.journalEntry.count({
      where: {
        storeId: data.store.id,
        sourceType: "SALE",
      },
    })).toBe(0);

    expect(await prisma.journalEntry.count({
      where: {
        storeId: data.store.id,
        sourceType: "OPENING_BALANCE",
      },
    })).toBe(1);
  });



  it("posts valued stock damage and count adjustments", async () => {
    const data = await createFixture();

    const base = {
      storeId: data.store.id,
      userId: data.owner.id,
      productId: data.product.id,
    };

    await prisma.$transaction(async (tx) => {
      await tx.store.update({
        where: { id: data.store.id },
        data: { accountingStatus: "PREPARING" },
      });

      const valuation = await initializeStockValuation(tx, {
        ...base,
        expectedQuantity: new Prisma.Decimal("10"),
        unitCost: new Prisma.Decimal("8"),
        note: "Integration opening stock",
      });

      await ensureTestAccounts(tx, data.store.id);

      await createTestOpeningJournal(tx, {
        storeId: data.store.id,
        userId: data.owner.id,
        description: "Test opening balance",
        sourceType: "OPENING_BALANCE",
        sourceId: valuation.movementId,
        idempotencyKey: `TEST_OPENING:${data.product.id}`,
        lines: [
          { accountCode: "153", debit: valuation.inventoryValue },
          { accountCode: "500", credit: valuation.inventoryValue },
        ],
      });

      await tx.store.update({
        where: { id: data.store.id },
        data: {
          accountingStatus: "ACTIVE",
          accountingActivatedAt: new Date(),
        },
      });
    });

    async function checkInventory(quantity: string, value: string) {
      const inventory = await prisma.inventory.findUniqueOrThrow({
        where: { productId: data.product.id },
      });

      expect(inventory.quantity.toFixed(3)).toBe(quantity);
      expect(inventory.inventoryValue?.toFixed(2)).toBe(value);
      expect(inventory.averageCost?.toFixed(6)).toBe("8.000000");
    }

    async function checkJournal(
      movementId: string,
      debitAccount: string,
      creditAccount: string,
      amount: string,
    ) {
      const journal = await prisma.journalEntry.findFirstOrThrow({
        where: {
          storeId: data.store.id,
          sourceType: "STOCK_ADJUSTMENT",
          sourceId: movementId,
        },
        include: {
          lines: { include: { account: true } },
        },
      });

      expect(journal.status).toBe("POSTED");
      expect(journal.lines).toHaveLength(2);

      expect(Object.fromEntries(
        journal.lines.map((line) => [
          line.account.code,
          [line.debit.toFixed(2), line.credit.toFixed(2)],
        ])
      )).toEqual({
        [debitAccount]: [amount, "0.00"],
        [creditAccount]: ["0.00", amount],
      });
    }

    const damage = await removeStock(prisma, {
      ...base,
      quantity: "2",
      reason: "DAMAGED",
      note: "Integration damaged stock",
    });

    await checkInventory("8.000", "64.00");
    await checkJournal(damage.movementId, "689", "153", "16.00");

    const shortage = await setStockCount(prisma, {
      ...base,
      expectedQuantity: "8",
      quantity: "7",
      note: "Integration stock shortage",
    });

    await checkInventory("7.000", "56.00");
    await checkJournal(shortage.movementId, "197", "153", "8.00");

    const surplus = await setStockCount(prisma, {
      ...base,
      expectedQuantity: "7",
      quantity: "10",
      confirmedUnitCost: "8",
      note: "Integration stock surplus",
    });

    await checkInventory("10.000", "80.00");
    await checkJournal(surplus.movementId, "153", "397", "24.00");

    expect(await prisma.journalEntry.count({
      where: {
        storeId: data.store.id,
        sourceType: "STOCK_ADJUSTMENT",
      },
    })).toBe(3);
  });


  it("initializes opening stock valuation exactly once without duplicate accounting", async () => {
    const { store, owner, product } = await createFixture();

    const input = {
      storeId: store.id,
      userId: owner.id,
      productId: product.id,
      expectedQuantity: new Prisma.Decimal("10"),
      unitCost: new Prisma.Decimal("7"),
      note: "Integration opening stock",
    };

    await expect(
      prisma.$transaction((tx) =>
        initializeStockValuation(tx, input)
      )
    ).rejects.toThrow("ACCOUNTING_NOT_PREPARING");

    await prisma.store.update({
      where: { id: store.id },
      data: { accountingStatus: "PREPARING" },
    });

    await prisma.$transaction((tx) =>
      initializeStockValuation(tx, input)
    );

    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: product.id },
    });

    expect(inventory.quantity.toFixed(3)).toBe("10.000");
    expect(inventory.averageCost?.toFixed(6)).toBe("7.000000");
    expect(inventory.inventoryValue?.toFixed(2)).toBe("70.00");

    await expect(
      prisma.$transaction((tx) =>
        initializeStockValuation(tx, input)
      )
    ).rejects.toThrow();

    expect(await prisma.journalEntry.count({
      where: { storeId: store.id },
    })).toBe(0);

    expect(await prisma.stockMovement.count({
      where: { storeId: store.id, productId: product.id },
    })).toBe(1);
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
    expect(ownerDashboard).toContain("Bugünkü net ciro");
    expect(ownerDashboard).toContain("Brüt kâr");
    expect(ownerDashboard).toContain("25,00");
    expect(ownerDashboard).toContain("6,83");
    expect(ownerDashboard).not.toContain(otherStore.product.name);

    signIn(data.cashier);
    const cashierDashboard = textContent(await HomePage());
    expect(cashierDashboard).toContain("Bugünkü satışlarım");
    expect(cashierDashboard).not.toContain("Bugünkü net ciro");
    expect(cashierDashboard).not.toContain("Brüt kâr");
    expect(cashierDashboard).not.toContain("Tahmini faaliyet sonucu");
    expect(cashierDashboard).not.toContain("Tedarikçi borçları");
    expect(cashierDashboard).not.toContain("Müşteri alacakları");
  });


  it("records sales using weighted average inventory cost", async () => {
    const data = await createFixture();

    await prisma.$transaction(async (tx) => {
      await tx.store.update({
        where: { id: data.store.id },
        data: { accountingStatus: "PREPARING" },
      });

      const valuation = await initializeStockValuation(tx, {
        storeId: data.store.id,
        userId: data.owner.id,
        productId: data.product.id,
        expectedQuantity: new Prisma.Decimal("10"),
        unitCost: new Prisma.Decimal("7"),
        note: "Integration opening stock",
      });

      await ensureTestAccounts(tx, data.store.id);

      await createTestOpeningJournal(tx, {
        storeId: data.store.id,
        userId: data.owner.id,
        description: "Test opening balance",
        sourceType: "OPENING_BALANCE",
        sourceId: valuation.movementId,
        idempotencyKey: `TEST_OPENING:${data.product.id}`,
        lines: [
          { accountCode: "153", debit: valuation.inventoryValue },
          { accountCode: "500", credit: valuation.inventoryValue },
        ],
      });

      await tx.store.update({
        where: { id: data.store.id },
        data: {
          accountingStatus: "ACTIVE",
          accountingActivatedAt: new Date(),
        },
      });
    });

    signIn(data.manager);

    await expectRedirect(
      createPurchase(formData({
        supplierId: data.supplier.id,
        invoiceNumber: "VALUED-SALE-01",
        idempotencyKey: randomUUID(),
        paymentChannel: "CASH",
        paidAmount: "0",
        items: JSON.stringify([{
          productId: data.product.id,
          quantity: "10",
          unitCost: "9",
          vatRate: "20",
          priceIncludesVat: false,
          discountAmount: "0",
        }]),
      })),
      /NEXT_REDIRECT:\/purchases\?created=/,
    );

    await openTill(data.owner, "0.00");
    signIn(data.cashier);

    const key = randomUUID();

    const result = await completeSale(
      key,
      [{ productId: data.product.id, quantity: 5 }],
      "CASH",
      undefined,
      "0",
      "62.50",
    );

    expect(result).toMatchObject({
      success: true,
      total: "62.50",
    });

    const sale = await prisma.sale.findFirstOrThrow({
      where: { storeId: data.store.id },
      include: { items: true },
    });

    expect(sale.items).toHaveLength(1);
    expect(sale.items[0].unitCost?.toFixed(6)).toBe("8.000000");
    expect(sale.items[0].costAmount?.toFixed(2)).toBe("40.00");

    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });

    expect(inventory.quantity.toFixed(3)).toBe("15.000");
    expect(inventory.averageCost?.toFixed(6)).toBe("8.000000");
    expect(inventory.inventoryValue?.toFixed(2)).toBe("120.00");

    const movement = await prisma.stockMovement.findFirstOrThrow({
      where: {
        storeId: data.store.id,
        saleId: sale.id,
        type: "SALE",
      },
    });

    expect(movement.valueBefore?.toFixed(2)).toBe("160.00");
    expect(movement.valueChange?.toFixed(2)).toBe("-40.00");
    expect(movement.valueAfter?.toFixed(2)).toBe("120.00");

    const journal = await prisma.journalEntry.findFirstOrThrow({
      where: {
        storeId: data.store.id,
        sourceType: "SALE",
        sourceId: sale.id,
      },
      include: {
        lines: { include: { account: true } },
      },
    });

    expect(journal.status).toBe("POSTED");
    expect(journal.lines).toHaveLength(5);

    expect(Object.fromEntries(
      journal.lines.map((line) => [
        line.account.code,
        [line.debit.toFixed(2), line.credit.toFixed(2)],
      ])
    )).toEqual({
      "100": ["62.50", "0.00"],
      "600": ["0.00", "52.08"],
      "391": ["0.00", "10.42"],
      "621": ["40.00", "0.00"],
      "153": ["0.00", "40.00"],
    });

    const retry = await completeSale(
      key,
      [{ productId: data.product.id, quantity: 5 }],
      "CASH",
      undefined,
      "0",
      "62.50",
    );

    expect(retry).toMatchObject({ success: true });

    expect(await prisma.sale.count({
      where: { storeId: data.store.id },
    })).toBe(1);

    expect(await prisma.journalEntry.count({
      where: {
        storeId: data.store.id,
        sourceType: "SALE",
      },
    })).toBe(1);

    const finalInventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });

    expect(finalInventory.quantity.toFixed(3)).toBe("15.000");
    expect(finalInventory.inventoryValue?.toFixed(2)).toBe("120.00");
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

    const saleJournals = await prisma.journalEntry.findMany({
      where: {
        storeId: data.store.id,
        sourceType: "SALE",
      },
      include: {
        lines: { include: { account: true } },
      },
    });

    expect(saleJournals).toHaveLength(3);

    const balances: Record<
      string,
      { debit: number; credit: number }
    > = {};

    for (const journal of saleJournals) {
      expect(journal.status).toBe("POSTED");
      expect(journal.postedAt).not.toBeNull();
      expect(journal.idempotencyKey).toBe(
        `SALE:${journal.sourceId}`,
      );

      let debit = 0;
      let credit = 0;

      for (const line of journal.lines) {
        expect(line.account.storeId).toBe(data.store.id);

        const d = Number(line.debit.mul(100).toFixed(0));
        const c = Number(line.credit.mul(100).toFixed(0));

        expect(
          (d > 0 && c === 0) || (c > 0 && d === 0),
        ).toBe(true);

        debit += d;
        credit += c;

        const balance = balances[line.account.code] ?? {
          debit: 0,
          credit: 0,
        };

        balance.debit += d;
        balance.credit += c;

        balances[line.account.code] = balance;
      }

      expect(debit).toBe(credit);
      expect(debit).toBeGreaterThan(0);
    }

    expect(saleJournals.map((j) => j.sourceId).sort())
      .toEqual(sales.map((sale) => sale.id).sort());

    expect(balances).toEqual({
      "100": { debit: 2500, credit: 0 },
      "108": { debit: 1000, credit: 0 },
      "120": { debit: 1250, credit: 0 },
      "600": { debit: 0, credit: 3958 },
      "391": { debit: 0, credit: 792 },
      "621": { debit: 2800, credit: 0 },
      "153": { debit: 0, credit: 2800 },
    });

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

    const mixedJournals = await prisma.journalEntry.findMany({
      where: {
        storeId: data.store.id,
        sourceType: "SALE",
      },
      include: {
        lines: { include: { account: true } },
      },
    });

    expect(mixedJournals).toHaveLength(1);

    const journal = mixedJournals[0];

    expect(journal.sourceId).toBe(sale.saleId);
    expect(journal.status).toBe("POSTED");
    expect(journal.idempotencyKey).toBe(
      `SALE:${sale.saleId}`,
    );

    expect(journal.lines).toHaveLength(7);

    expect(
      Object.fromEntries(
        journal.lines.map((line) => [
          line.account.code,
          {
            debit: line.debit.toFixed(2),
            credit: line.credit.toFixed(2),
          },
        ]),
      ),
    ).toEqual({
      "100": { debit: "5.00", credit: "0.00" },
      "108": { debit: "10.00", credit: "0.00" },
      "120": { debit: "10.00", credit: "0.00" },
      "600": { debit: "0.00", credit: "20.83" },
      "391": { debit: "0.00", credit: "4.17" },
      "621": { debit: "14.00", credit: "0.00" },
      "153": { debit: "0.00", credit: "14.00" },
    });

    expect(
      journal.lines.every(
        (line) => line.account.storeId === data.store.id,
      ),
    ).toBe(true);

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

    const returnJournals = await prisma.journalEntry.findMany({
      where: {
        storeId: data.store.id,
        sourceType: "SALE_RETURN",
      },
      include: {
        lines: { include: { account: true } },
      },
    });

    expect(returnJournals).toHaveLength(2);

    expect(returnJournals.map((entry) => entry.sourceId).sort())
      .toEqual(allReturns.map((entry) => entry.id).sort());

    const returnTotals: Record<string, {
      debit: number;
      credit: number;
    }> = {};

    for (const entry of returnJournals) {
      expect(entry.status).toBe("POSTED");
      expect(entry.idempotencyKey)
        .toBe(`SALE_RETURN:${entry.sourceId}`);

      let debit = 0;
      let credit = 0;

      for (const line of entry.lines) {
        expect(line.account.storeId).toBe(data.store.id);

        const d = Math.round(Number(line.debit) * 100);
        const c = Math.round(Number(line.credit) * 100);

        debit += d;
        credit += c;

        const balance = returnTotals[line.account.code] ??=
          { debit: 0, credit: 0 };

        balance.debit += d;
        balance.credit += c;
      }

      expect(debit).toBe(credit);
      expect(debit).toBeGreaterThan(0);
    }

    expect(returnTotals).toEqual({
      "100": { debit: 0, credit: 500 },
      "108": { debit: 0, credit: 1000 },
      "120": { debit: 0, credit: 1000 },
      "610": { debit: 2083, credit: 0 },
      "391": { debit: 417, credit: 0 },
      "153": { debit: 1400, credit: 0 },
      "621": { debit: 0, credit: 1400 },
    });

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


  it("restores original sale cost after partial return and cancellation", async () => {
    const data = await createFixture();

    await prisma.$transaction(async (tx) => {
      await tx.store.update({
        where: { id: data.store.id },
        data: { accountingStatus: "PREPARING" },
      });

      const valuation = await initializeStockValuation(tx, {
        storeId: data.store.id,
        userId: data.owner.id,
        productId: data.product.id,
        expectedQuantity: new Prisma.Decimal("10"),
        unitCost: new Prisma.Decimal("8"),
        note: "Integration opening stock",
      });

      await ensureTestAccounts(tx, data.store.id);

      await createTestOpeningJournal(tx, {
        storeId: data.store.id,
        userId: data.owner.id,
        description: "Test opening balance",
        sourceType: "OPENING_BALANCE",
        sourceId: valuation.movementId,
        idempotencyKey: `TEST_OPENING:${data.product.id}`,
        lines: [
          { accountCode: "153", debit: valuation.inventoryValue },
          { accountCode: "500", credit: valuation.inventoryValue },
        ],
      });

      await tx.store.update({
        where: { id: data.store.id },
        data: {
          accountingStatus: "ACTIVE",
          accountingActivatedAt: new Date(),
        },
      });
    });

    await openTill(data.owner, "0.00");
    signIn(data.cashier);

    const sale = await completeSale(
      randomUUID(),
      [{ productId: data.product.id, quantity: 5 }],
      "CASH",
      undefined,
      "0",
      "62.50",
    );

    expect(sale.success).toBe(true);
    if (!sale.success) throw new Error("SALE_FAILED");

    const item = await prisma.saleItem.findFirstOrThrow({
      where: { saleId: sale.saleId },
    });

    expect(item.costAmount?.toFixed(2)).toBe("40.00");

    signIn(data.owner);

    await expectRedirect(
      createPurchase(formData({
        supplierId: data.supplier.id,
        invoiceNumber: "RETURN-COST-01",
        idempotencyKey: randomUUID(),
        paymentChannel: "CASH",
        paidAmount: "0",
        items: JSON.stringify([{
          productId: data.product.id,
          quantity: "5",
          unitCost: "12",
          vatRate: "20",
          priceIncludesVat: false,
          discountAmount: "0",
        }]),
      })),
      /NEXT_REDIRECT:\/purchases\?created=/,
    );

    let inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });

    expect(inventory.quantity.toFixed(3)).toBe("10.000");
    expect(inventory.averageCost?.toFixed(6)).toBe("10.000000");
    expect(inventory.inventoryValue?.toFixed(2)).toBe("100.00");

    await expectRedirect(
      returnSale(formData({
        saleId: sale.saleId,
        saleItemId: item.id,
        ["quantity_" + item.id]: "2",
        method: "CASH",
      })),
      /NEXT_REDIRECT:\/sales\/history\?reversed=/,
    );

    inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });

    expect(inventory.quantity.toFixed(3)).toBe("12.000");
    expect(inventory.inventoryValue?.toFixed(2)).toBe("116.00");
    expect(inventory.averageCost?.toFixed(6)).toBe("9.666667");

    await expectRedirect(
      cancelSale(formData({
        saleId: sale.saleId,
        saleItemId: item.id,
        note: "Integration valued cancellation",
      })),
      /NEXT_REDIRECT:\/sales\/history\?reversed=/,
    );

    inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });

    expect(inventory.quantity.toFixed(3)).toBe("15.000");
    expect(inventory.inventoryValue?.toFixed(2)).toBe("140.00");
    expect(inventory.averageCost?.toFixed(6)).toBe("9.333333");

    const updatedSale = await prisma.sale.findUniqueOrThrow({
      where: { id: sale.saleId },
      include: { returns: { include: { items: true } } },
    });

    expect(updatedSale.status).toBe("VOIDED");
    expect(updatedSale.returns).toHaveLength(2);

    const returnedCosts = updatedSale.returns
      .flatMap((entry) => entry.items)
      .map((entry) => entry.costAmount?.toFixed(2))
      .sort();

    expect(returnedCosts).toEqual(["16.00", "24.00"]);

    const journals = await prisma.journalEntry.findMany({
      where: {
        storeId: data.store.id,
        sourceType: "SALE_RETURN",
      },
      include: {
        lines: { include: { account: true } },
      },
    });

    expect(journals).toHaveLength(2);

    const totals: Record<string, { debit: number; credit: number }> = {};

    for (const journal of journals) {
      expect(journal.status).toBe("POSTED");

      let debit = 0;
      let credit = 0;

      for (const line of journal.lines) {
        const d = Number(line.debit.mul(100).toFixed(0));
        const c = Number(line.credit.mul(100).toFixed(0));

        debit += d;
        credit += c;

        const total = totals[line.account.code] ??= {
          debit: 0,
          credit: 0,
        };

        total.debit += d;
        total.credit += c;
      }

      expect(debit).toBe(credit);
    }

    expect(totals).toEqual({
      "100": { debit: 0, credit: 6250 },
      "610": { debit: 5208, credit: 0 },
      "391": { debit: 1042, credit: 0 },
      "153": { debit: 4000, credit: 0 },
      "621": { debit: 0, credit: 4000 },
    });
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

    const supplierPaymentKey = randomUUID();

    await expectRedirect(
      recordSupplierPayment(
        formData({
          supplierId: data.supplier.id,
          idempotencyKey: supplierPaymentKey,
          amount: "2.75",
          method: "CASH",
          note: "Supplier balance payment",
        }),
      ),
      `/suppliers/${data.supplier.id}?payment=1`,
    );
    // Retrying the same payment must not change the balance again.
    await expectRedirect(
      recordSupplierPayment(
        formData({
          supplierId: data.supplier.id,
          idempotencyKey: supplierPaymentKey,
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

  it.each([
    { channel: "CASH", account: "100", inclusive: false },
    { channel: "BANK_TRANSFER", account: "102", inclusive: true },
    { channel: "DEBIT_CARD", account: "102", inclusive: false },
    { channel: "CREDIT_CARD", account: "300.01", inclusive: true },
  ])(
    "records purchase tax, discount and accounting with $channel",
    async ({ channel, account, inclusive }) => {
      const data = await createFixture();

      if (channel === "CASH") {
        await openTill(data.owner);
      }

      signIn(data.manager);

      const payload = {
        supplierId: data.supplier.id,
        invoiceNumber: "MASTER-INVOICE-01",
        invoiceDate: "2026-12-16",
        dueDate: "2027-01-16",
        idempotencyKey: `purchase-master-${channel}`,
        paymentChannel: channel,
        paidAmount: "500.00",
        items: JSON.stringify([
          {
            productId: data.product.id,
            quantity: "10",
            unitCost: inclusive ? "120.00" : "100.00",
            vatRate: "20",
            priceIncludesVat: inclusive,
            discountAmount: inclusive ? "120.00" : "100.00",
          },
        ]),
      };

      for (let attempt = 0; attempt < 2; attempt++) {
        await expectRedirect(
          createPurchase(formData(payload)),
          /NEXT_REDIRECT:\/purchases\?created=/,
        );
      }

      const purchases = await prisma.purchase.findMany({
        where: { storeId: data.store.id },
        include: { items: true },
      });

      expect(purchases).toHaveLength(1);

      const purchase = purchases[0];

      expect(purchase.total.toFixed(2)).toBe("1080.00");
      expect(purchase.netAmount?.toFixed(2)).toBe("900.00");
      expect(purchase.vatAmount?.toFixed(2)).toBe("180.00");
      expect(purchase.paidAmount.toFixed(2)).toBe("500.00");
      expect(purchase.items).toHaveLength(1);
      expect(purchase.items[0].vatRate?.toFixed(2)).toBe("20.00");
      expect(purchase.items[0].priceIncludesVat).toBe(inclusive);
      expect(purchase.items[0].netAmount?.toFixed(2)).toBe("900.00");

      expect(purchase.invoiceDate?.toISOString().slice(0, 10))
        .toBe("2026-12-16");

      expect(purchase.dueDate?.toISOString().slice(0, 10))
        .toBe("2027-01-16");

      const supplier = await prisma.supplier.findUniqueOrThrow({
        where: { id: data.supplier.id },
      });

      const inventory = await prisma.inventory.findUniqueOrThrow({
        where: { productId: data.product.id },
      });

      const product = await prisma.product.findUniqueOrThrow({
        where: { id: data.product.id },
      });

      expect(supplier.balance.toFixed(2)).toBe("580.00");
      expect(inventory.quantity.toFixed(3)).toBe("20.000");
      expect(product.purchasePrice.toFixed(2)).toBe("90.00");

      const ledger = await prisma.supplierLedgerEntry.findMany({
        where: {
          storeId: data.store.id,
          purchaseId: purchase.id,
        },
      });

      expect(ledger).toHaveLength(2);

      const payment = ledger.find(entry => entry.type === "PAYMENT");

      expect(payment?.amount.toFixed(2)).toBe("-500.00");
      expect(payment?.paymentChannel).toBe(channel);

      const journals = await prisma.journalEntry.findMany({
        where: { storeId: data.store.id },
        include: {
          lines: { include: { account: true } },
        },
      });

      expect(journals).toHaveLength(2);

      for (const journal of journals) {
        expect(journal.status).toBe("POSTED");

        const debit = journal.lines.reduce(
          (sum, line) => sum + Math.round(Number(line.debit) * 100),
          0,
        );

        const credit = journal.lines.reduce(
          (sum, line) => sum + Math.round(Number(line.credit) * 100),
          0,
        );

        expect(debit).toBe(credit);
        expect(debit).toBeGreaterThan(0);

        expect(journal.lines.every(
          line => line.account.storeId === data.store.id
        )).toBe(true);
      }

      const purchaseJournal = journals.find(
        entry => entry.sourceType === "PURCHASE"
      );

      const paymentJournal = journals.find(
        entry => entry.sourceType === "SUPPLIER_PAYMENT"
      );

      expect(purchaseJournal?.sourceId).toBe(purchase.id);
      expect(paymentJournal?.sourceId).toBe(payment?.id);

      function amounts(
        journal: typeof purchaseJournal
      ) {
        return Object.fromEntries(
          (journal?.lines ?? []).map(line => [
            line.account.code,
            [line.debit.toFixed(2), line.credit.toFixed(2)],
          ])
        );
      }

      expect(amounts(purchaseJournal)).toEqual({
        "153": ["900.00", "0.00"],
        "191": ["180.00", "0.00"],
        "320": ["0.00", "1080.00"],
      });

      expect(amounts(paymentJournal)).toEqual({
        "320": ["500.00", "0.00"],
        [account]: ["0.00", "500.00"],
      });

      const cashMovements = await prisma.cashMovement.findMany({
        where: {
          storeId: data.store.id,
          type: "SUPPLIER_PAYMENT",
        },
      });

      expect(cashMovements).toHaveLength(channel === "CASH" ? 1 : 0);

      if (channel === "CASH") {
        expect(cashMovements[0].amount.toFixed(2)).toBe("-500.00");
        expect(cashMovements[0].supplierLedgerEntryId).toBe(payment?.id);
      }

      await expectRedirect(
        createPurchase(formData({
          ...payload,
          paidAmount: "600.00",
        })),
        /NEXT_REDIRECT:\/purchases\?error=duplicate/,
      );

      expect(await prisma.purchase.count({
        where: { storeId: data.store.id },
      })).toBe(1);

      expect(await prisma.journalEntry.count({
        where: { storeId: data.store.id },
      })).toBe(2);
    },
  );


  it("updates weighted average stock valuation after a purchase", async () => {
    const data = await createFixture();

    await prisma.$transaction(async (tx) => {
      await tx.store.update({
        where: { id: data.store.id },
        data: { accountingStatus: "PREPARING" },
      });

      const valuation = await initializeStockValuation(tx, {
        storeId: data.store.id,
        userId: data.owner.id,
        productId: data.product.id,
        expectedQuantity: new Prisma.Decimal("10"),
        unitCost: new Prisma.Decimal("7"),
        note: "Integration opening stock",
      });

      await ensureTestAccounts(tx, data.store.id);

      await createTestOpeningJournal(tx, {
        storeId: data.store.id,
        userId: data.owner.id,
        description: "Test opening balance",
        sourceType: "OPENING_BALANCE",
        sourceId: valuation.movementId,
        idempotencyKey: `TEST_OPENING:${data.product.id}`,
        lines: [
          { accountCode: "153", debit: valuation.inventoryValue },
          { accountCode: "500", credit: valuation.inventoryValue },
        ],
      });

      await tx.store.update({
        where: { id: data.store.id },
        data: {
          accountingStatus: "ACTIVE",
          accountingActivatedAt: new Date(),
        },
      });
    });

    signIn(data.manager);

    await expectRedirect(
      createPurchase(formData({
        supplierId: data.supplier.id,
        invoiceNumber: "WEIGHTED-AVERAGE-01",
        idempotencyKey: "weighted-average-purchase-01",
        paymentChannel: "CASH",
        paidAmount: "0",
        items: JSON.stringify([
          {
            productId: data.product.id,
            quantity: "10",
            unitCost: "9",
            vatRate: "20",
            priceIncludesVat: false,
            discountAmount: "0",
          },
        ]),
      })),
      /NEXT_REDIRECT:\/purchases\?created=/,
    );

    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });

    expect(inventory.quantity.toFixed(3)).toBe("20.000");
    expect(inventory.averageCost?.toFixed(6)).toBe("8.000000");
    expect(inventory.inventoryValue?.toFixed(2)).toBe("160.00");

    const movement = await prisma.stockMovement.findFirstOrThrow({
      where: {
        storeId: data.store.id,
        productId: data.product.id,
        type: "PURCHASE",
      },
    });

    expect(movement.unitCost?.toFixed(6)).toBe("9.000000");
    expect(movement.valueBefore?.toFixed(2)).toBe("70.00");
    expect(movement.valueChange?.toFixed(2)).toBe("90.00");
    expect(movement.valueAfter?.toFixed(2)).toBe("160.00");

    const supplier = await prisma.supplier.findUniqueOrThrow({
      where: { id: data.supplier.id },
    });

    expect(supplier.balance.toFixed(2)).toBe("108.00");

    const journal = await prisma.journalEntry.findFirstOrThrow({
      where: {
        storeId: data.store.id,
        sourceType: "PURCHASE",
      },
      include: {
        lines: { include: { account: true } },
      },
    });

    expect(journal.status).toBe("POSTED");
    expect(journal.lines).toHaveLength(3);

    const amounts = Object.fromEntries(
      journal.lines.map((line) => [
        line.account.code,
        [line.debit.toFixed(2), line.credit.toFixed(2)],
      ])
    );

    expect(amounts).toEqual({
      "153": ["90.00", "0.00"],
      "191": ["18.00", "0.00"],
      "320": ["0.00", "108.00"],
    });
  });




  it("records unpaid purchase without cash movement", async () => {
    const data = await createFixture();
    signIn(data.manager);

    await expectRedirect(
      createPurchase(formData({
        supplierId: data.supplier.id,
        invoiceNumber: "UNPAID-INVOICE",
        idempotencyKey: "unpaid-purchase-master-01",
        paymentChannel: "CASH",
        paidAmount: "0",
        items: JSON.stringify([
          {
            productId: data.product.id,
            quantity: "5",
            unitCost: "100",
            vatRate: "20",
            priceIncludesVat: false,
            discountAmount: "0",
          },
        ]),
      })),
      /NEXT_REDIRECT:\/purchases\?created=/,
    );

    const supplier = await prisma.supplier.findUniqueOrThrow({
      where: { id: data.supplier.id },
    });

    expect(supplier.balance.toFixed(2)).toBe("600.00");

    const journals = await prisma.journalEntry.findMany({
      where: { storeId: data.store.id },
    });

    expect(journals).toHaveLength(1);
    expect(journals[0].sourceType).toBe("PURCHASE");

    expect(await prisma.cashMovement.count({
      where: { storeId: data.store.id },
    })).toBe(0);

    expect(await prisma.supplierLedgerEntry.count({
      where: {
        storeId: data.store.id,
        type: "PAYMENT",
      },
    })).toBe(0);
  });

  it("rolls back purchase accounting when cash session is missing", async () => {
    const data = await createFixture();
    signIn(data.manager);

    await expectRedirect(
      createPurchase(formData({
        supplierId: data.supplier.id,
        invoiceNumber: "ROLLBACK-INVOICE",
        idempotencyKey: "rollback-purchase-master-01",
        paymentChannel: "CASH",
        paidAmount: "100",
        items: JSON.stringify([
          {
            productId: data.product.id,
            quantity: "5",
            unitCost: "100",
            vatRate: "20",
            priceIncludesVat: false,
            discountAmount: "0",
          },
        ]),
      })),
      /NEXT_REDIRECT:\/purchases\?error=session/,
    );

    const supplier = await prisma.supplier.findUniqueOrThrow({
      where: { id: data.supplier.id },
    });

    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });

    const product = await prisma.product.findUniqueOrThrow({
      where: { id: data.product.id },
    });

    expect(supplier.balance.toFixed(2)).toBe("0.00");
    expect(inventory.quantity.toFixed(3)).toBe("10.000");
    expect(product.purchasePrice.toFixed(2)).toBe("7.00");

    expect(await prisma.purchase.count({
      where: { storeId: data.store.id },
    })).toBe(0);

    expect(await prisma.stockMovement.count({
      where: {
        storeId: data.store.id,
        type: "PURCHASE",
      },
    })).toBe(0);

    expect(await prisma.supplierLedgerEntry.count({
      where: { storeId: data.store.id },
    })).toBe(0);

    expect(await prisma.journalEntry.count({
      where: { storeId: data.store.id },
    })).toBe(0);

    expect(await prisma.cashMovement.count({
      where: { storeId: data.store.id },
    })).toBe(0);
  });

  it("rejects cross-store purchases and invalid payments", async () => {
    const data = await createFixture();
    const other = await createFixture();

    signIn(data.manager);

    const item = {
      productId: data.product.id,
      quantity: "5",
      unitCost: "100",
      vatRate: "20",
      priceIncludesVat: false,
      discountAmount: "0",
    };

    const payload = {
      supplierId: data.supplier.id,
      invoiceNumber: "INVALID-INVOICE",
      idempotencyKey: "invalid-purchase-master-01",
      paymentChannel: "BANK_TRANSFER",
      paidAmount: "0",
      items: JSON.stringify([item]),
    };

    await expectRedirect(
      createPurchase(formData({
        ...payload,
        supplierId: other.supplier.id,
      })),
      /NEXT_REDIRECT:\/purchases\?error=supplier/,
    );

    await expectRedirect(
      createPurchase(formData({
        ...payload,
        items: JSON.stringify([
          { ...item, productId: other.product.id },
        ]),
      })),
      /NEXT_REDIRECT:\/purchases\?error=products/,
    );

    await expectRedirect(
      createPurchase(formData({
        ...payload,
        paidAmount: "601",
      })),
      /NEXT_REDIRECT:\/purchases\?error=payment/,
    );

    await expectRedirect(
      createPurchase(formData({
        ...payload,
        invoiceDate: "2026-12-16",
        dueDate: "2026-12-15",
      })),
      /NEXT_REDIRECT:\/purchases\?error=date/,
    );

    for (const fixture of [data, other]) {
      const storeId = fixture.store.id;

      const inventory = await prisma.inventory.findUniqueOrThrow({
        where: { productId: fixture.product.id },
      });

      const supplier = await prisma.supplier.findUniqueOrThrow({
        where: { id: fixture.supplier.id },
      });

      expect(inventory.quantity.toFixed(3)).toBe("10.000");
      expect(supplier.balance.toFixed(2)).toBe("0.00");

      expect(await prisma.purchase.count({
        where: { storeId },
      })).toBe(0);

      expect(await prisma.journalEntry.count({
        where: { storeId },
      })).toBe(0);

      expect(await prisma.supplierLedgerEntry.count({
        where: { storeId },
      })).toBe(0);

      expect(await prisma.cashMovement.count({
        where: { storeId },
      })).toBe(0);

      expect(await prisma.stockMovement.count({
        where: { storeId, type: "PURCHASE" },
      })).toBe(0);
    }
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
          idempotencyKey: randomUUID(),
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
          idempotencyKey: randomUUID(),
          amount: "5.00",
          operation: "OWNER_LOAN",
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

    const journals = await prisma.journalEntry.findMany({
      where: {
        storeId: data.store.id,
        sourceType: "SALE",
      },
    });

    expect(journals).toHaveLength(1);
    expect(journals[0].sourceId).toBe(results[0].saleId);
    expect(journals[0].status).toBe("POSTED");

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

    expect(await prisma.journalEntry.count({
      where: { storeId: insufficient.store.id },
    })).toBe(0);

    expect(await prisma.cashMovement.count({
      where: { storeId: insufficient.store.id },
    })).toBe(0);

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

    expect(await prisma.journalEntry.count({
      where: { storeId: noTill.store.id },
    })).toBe(0);

    expect(await prisma.cashMovement.count({
      where: { storeId: noTill.store.id },
    })).toBe(0);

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
        expenses: 0,
      });

      const saleGross = new Prisma.Decimal("12.50");
      const saleVat = saleGross.mul(20).div(120)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const expectedNetSales = saleGross.minus(saleVat).mul(2).toNumber();
      const expectedCostOfGoods = 2 * 7;
      const expectedGrossProfit = expectedNetSales - expectedCostOfGoods;

      expect(report.summary.grossProfit).toBeCloseTo(expectedGrossProfit, 2);
      expect(report.summary.netProfit).toBeCloseTo(expectedGrossProfit, 2);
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

  it("protects the offline catalog API against unauthenticated and invalid users", async () => {
    const data = await createFixture();

    authState.session = undefined;
    const anonymous = await getOfflineCatalog();
    expect(anonymous.status).toBe(401);

    await prisma.user.update({
      where: { id: data.owner.id },
      data: { active: false },
    });

    signIn(data.owner);
    const inactive = await getOfflineCatalog();
    expect(inactive.status).toBe(401);

    await prisma.user.update({
      where: { id: data.owner.id },
      data: { active: true },
    });

    signIn(data.owner, data.owner.authVersion + 1);
    const stale = await getOfflineCatalog();
    expect(stale.status).toBe(401);
  });

  it("returns only the authenticated store catalog", async () => {
    const own = await createFixture();
    const foreign = await createFixture();

    authState.session = {
      user: {
        id: own.owner.id,
        storeId: own.store.id,
        authVersion: own.owner.authVersion,
      },
    };

    const response = await getOfflineCatalog();

    expect(response.status).toBe(200);

    const body = await response.json();

    expect(body.scope.storeId).toBe(own.store.id);
    expect(body.scope.userId).toBe(own.owner.id);

    expect(
      body.products.some(
        (product: { id: string }) => product.id === own.product.id,
      ),
    ).toBe(true);

    expect(
      body.products.some(
        (product: { id: string }) => product.id === foreign.product.id,
      ),
    ).toBe(false);

    expect(body.categories).toBeDefined();
    expect(body.cashSession).toBeNull();
    expect(body.customers).toBeUndefined();
    expect(body.suppliers).toBeUndefined();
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
