
import { ensureDefaultAccountsInTransaction as ensureTestAccounts } from "@/lib/accounting/accounts";
import { createJournalEntry as createTestOpeningJournal } from "@/lib/accounting/journal";
import { randomUUID, generateKeyPairSync, sign, createPublicKey, diffieHellman, hkdfSync, createCipheriv } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReactElement, ReactNode } from "react";
import { Client } from "pg";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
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
    throw Object.assign(new Error(`NEXT_REDIRECT:${destination}`), { digest: `NEXT_REDIRECT;replace;${destination};307;` });
  },
}));

import { prisma } from "@/lib/prisma";
import { returnToSupplier } from "@/lib/supplier-return";
import { savePlan } from "@/app/(workspace)/cash/plan/actions";
import {
  activateAccounting,
  beginAccountingTransition,
  closeAccountingPeriod,
  reconcileFinancialBalance,
  reconcileOpeningBalance,
  valueOpeningStock,
  valueEmptyOpeningStock,
} from "@/app/(workspace)/accounting/actions";
import { createProduct } from "@/app/(workspace)/products/new/actions";
import { submitPartyOpening } from "@/app/(workspace)/accounting/party-opening-actions";
import { importProducts } from "@/app/(workspace)/products/import/actions";
import { runProductImport } from "@/lib/product-import";
import { Prisma } from "@/generated/prisma/client";
import { initializeStockValuation } from "@/lib/accounting/opening-stock";
import { getAccountingReconciliation } from "@/lib/accounting/reconciliation";
import { applyPartyPosition, classifyReturnCredit, openPartyPosition, remainingPosition, reversePartyPosition, settlePartyPosition } from "@/lib/accounting/party-positions";
import { getInventoryInsights } from "@/lib/inventory-insights-query";
import { getAssistantOverview } from "@/lib/smart-assistant/engine";
import { reviewCompletedCampaigns } from "@/lib/smart-assistant/campaign-review";
import { getExpenseAnomaly, getOpenCashEstimate, getTradeExposure } from "@/lib/smart-assistant/finance";
import { getProductMarginReview } from "@/lib/smart-assistant/profitability";
import { compareCompletedSales, getSalesByPayment } from "@/lib/smart-assistant/sales";
import { estimatePurchasePlan } from "@/lib/smart-assistant/purchasing";
import { removeStock, setStockCount } from "@/lib/stock";
import { consumeRateLimit } from "@/lib/rate-limit";
import SalesHistoryPage from "@/app/(workspace)/sales/history/page";
import CustomerAccountPage from "@/app/(workspace)/customers/[id]/page";
import CustomersPage from "@/app/(workspace)/customers/page";
import { GET as exportCustomerStatement } from "@/app/(workspace)/customers/[id]/statement/route";
import { GET as exportSupplierStatement } from "@/app/(workspace)/suppliers/[id]/statement/route";
import { GET as exportTrialBalance } from "@/app/(workspace)/accounting/trial-balance/route";
import { GET as exportBook } from "@/app/(workspace)/accounting/books/route";
import { bulkPricePreview } from "@/lib/bulk-pricing";
import { applyBulkPrices } from "@/app/(workspace)/products/pricing/actions";
import { createCampaign, setCampaignActive } from "@/app/(workspace)/products/campaigns/actions";
import SupplierDetailPage from "@/app/(workspace)/suppliers/[id]/page";
import {
  cancelSale as submitCancellation,
  completeSale,
  returnSale as submitReturn,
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
import { createProcurementDraft, changeProcurementStatus } from "@/app/(workspace)/purchases/orders/actions";
import { recordCustomerPayment } from "@/app/(workspace)/customers/actions";
import { readCardTerminalConfiguration } from "@/lib/card-terminal-store";
import { saveCardTerminal } from "@/app/(workspace)/sales/payment-terminal/actions";
import { collectPosCustomerPayment, savePosFavorites } from "@/app/(workspace)/sales/pos-tools-actions";
import { archiveSupplier, recordSupplierPayment } from "@/app/(workspace)/suppliers/actions";
import HomePage from "@/app/(workspace)/page";
import { GET as searchCustomers } from "@/app/api/customers/search/route";
import { GET as searchProducts } from "@/app/api/products/search/route";
import { GET as getOfflineCatalog } from "@/app/api/offline/catalog/route";
import { POST as postOfflineSale } from "@/app/api/offline/sales/route";
import { POST as requestCampaignOffer } from "@/app/api/sales/campaign-offer/route";
import { POST as postSealedSale } from "@/app/api/offline/sealed-sales/route";
import { issueOfflineGrant, offlineServerKeys, readAuthorizationValue } from "@/lib/offline/server-authorization";
import { POST as postDeviceStatus } from "@/app/api/offline/device-status/route";
import { saleSigningMessage, type SignedOfflineSale } from "@/lib/offline/authorization-types";
import { reviewOfflineReceipt } from "@/app/(workspace)/pos-devices/history/actions";
import {
  grantPosDeviceStaff,
  registerPosDevice,
  revokePosDevice,
  revokePosDeviceStaff,
} from "@/app/(workspace)/pos-devices/actions";
import { GET as exportReports } from "@/app/(workspace)/reports/export/route";
import ReportsPage from "@/app/(workspace)/reports/page";

type TestUser = {
  id: string;
  storeId: string;
  authVersion: number;
};

it("PostgreSQL rejects unauthorized calls across the authenticated Server Action inventory without business writes", async () => {
  const data = await createFixture();
  const other = await createFixture();
  const storeId = data.store.id;
  const modules = import.meta.glob<Record<string, (...args: unknown[]) => Promise<unknown>>>(
    "../../src/app/**/{actions,*-action,*-actions}.ts",
  );
  const manifest = await readFile(join(process.cwd(), "RELEASE_ACCESS_INVENTORY.md"), "utf8");
  const entries = [...manifest.matchAll(/^\| \[(src\/app\/\(workspace\)\/[^\r\n]+?\.ts)\]\(<[^>]+>\) \| (.+) \|$/gm)]
    .filter(([, path]) => /(?:^|[-/])actions?\.ts$/.test(path))
    .flatMap(([, path, names]) => [...names.matchAll(/`(\w+)`/g)].map(([, name]) => ({ path, name })));
  expect(entries).toHaveLength(78);
  expect(entries).toContainEqual({ path: "src/app/(workspace)/products/bulk-actions.ts", name: "previewBulkProductChange" });
  expect(entries).toContainEqual({ path: "src/app/(workspace)/products/bulk-actions.ts", name: "applyBulkProductChange" });
  expect(entries).toContainEqual({ path: "src/app/(workspace)/payment-verification-actions.ts", name: "verifyPendingPayment" });
  const operations = await Promise.all(entries.map(async ({ path, name }) => {
    const load = modules[`../../${path}`];
    expect(load, path).toBeTypeOf("function");
    const exports = await load();
    expect(typeof exports[name], name).toBe("function");
    return { name, invoke: exports[name] };
  }));
  const ownerOnly = new Set(["closeAccountingPeriod", "beginAccountingTransition", "valueOpeningStock",
    "reconcileOpeningBalance", "activateAccounting", "reconcileFinancialBalance", "reverseOpeningBalance",
    "cancelAccountingTransition", "undoOpeningStock", "submitPartyOpening", "createStaff", "updateStaff",
    "valueEmptyOpeningStock", "enableCustomerProductCredit", "reverseCustomerProductCredit", "saveAssistantSettings", "ownerServiceAction"]);
  const shared = new Set(["completeSale", "openCashSession", "closeCashSession"]);
  const readState = () => prisma.$queryRaw`
    SELECT
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM "Store" s WHERE s.id = ${storeId}) AS store,
      (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM "Inventory" i WHERE i."storeId" = ${storeId}) AS inventory,
      (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM "Product" p WHERE p."storeId" = ${storeId}) AS products,
      (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM "Customer" c WHERE c."storeId" = ${storeId}) AS customers,
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM "Supplier" s WHERE s."storeId" = ${storeId}) AS suppliers,
      (SELECT count(*) FROM "JournalEntry" WHERE "storeId" = ${storeId}) AS journals,
      (SELECT count(*) FROM "Sale" WHERE "storeId" = ${storeId}) AS sales,
      (SELECT count(*) FROM "CashMovement" WHERE "storeId" = ${storeId}) AS cash,
      (SELECT count(*) FROM "PartyPosition" WHERE "storeId" = ${storeId}) AS positions,
      (SELECT count(*) FROM "AuditEvent" WHERE "storeId" = ${storeId}) AS audit,
      (SELECT count(*) FROM "SaasSupportTicket" WHERE "storeId" = ${storeId}) AS support
  `;
  const before = await readState();
  let cases = 0;
  for (const [label, expected, applicable] of [
    ["anonymous", "/login", () => true],
    ["revoked", "/login", () => true],
    ["moved", "/login", () => true],
    ["inactive", "/login", () => true],
    ["cashier", "/", (name: string) => !shared.has(name)],
    ["manager", "/", (name: string) => ownerOnly.has(name)],
  ] as const) {
    signIn(data.owner, label === "revoked" ? data.owner.authVersion + 1 : data.owner.authVersion);
    if (label === "anonymous") authState.session = undefined;
    if (label === "moved") signIn({ ...data.owner, storeId: other.store.id });
    if (label === "inactive") await prisma.user.update({ where: { id: data.owner.id }, data: { active: false } });
    if (label === "cashier") signIn(data.cashier);
    if (label === "manager") signIn(data.manager);
    for (const operation of operations.filter(entry => applicable(entry.name))) {
      await expect(operation.invoke(), `${label}: ${operation.name}`).rejects.toMatchObject({ message: `NEXT_REDIRECT:${expected}` });
      cases++;
    }
    if (label === "inactive") await prisma.user.update({ where: { id: data.owner.id }, data: { active: true } });
    expect(await readState(), label).toEqual(before);
  }
  expect(cases).toBe(404);
}, 120_000);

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

// Existing action tests submit from a fresh history view.
async function submitFromCurrentHistory(action: typeof submitReturn, form: FormData) {
  const sale = await prisma.sale.findUnique({
    where: { id: String(form.get("saleId")) }, select: { returnVersion: true },
  });
  form.set("returnVersion", String(sale?.returnVersion ?? 0));
  return action(form);
}

const returnSale = (form: FormData) => submitFromCurrentHistory(submitReturn, form);
const cancelSale = (form: FormData) => submitFromCurrentHistory(submitCancellation, form);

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
  const dashboard = children.find((child): child is ReactElement<ReportDashboardTestProps> =>
    !!child && typeof child === "object" && "props" in child &&
    typeof child.props === "object" && child.props !== null &&
    "sales" in child.props && "summary" in child.props
  );
  if (!dashboard) throw new Error("ReportDashboard not rendered");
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

it("PostgreSQL posts classified balances, partial and full document offsets, and append-only reversals", async () => {
  const data = await createFixture();
  const foreign = await createFixture();
  const storeId = data.store.id;
  const actor = { storeId, userId: data.owner.id };
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.inventory.update({ where: { productId: data.product.id }, data: { averageCost: "4", inventoryValue: "40" } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, storeId);
    await createTestOpeningJournal(tx, {
      ...actor, description: "Stock opening for advance scenario", sourceType: "OPENING_BALANCE",
      idempotencyKey: "ADVANCE-TEST-OPENING-STOCK", lines: [{ accountCode: "153", debit: "40" }, { accountCode: "500", credit: "40" }],
    });
  });
  await openTill(data.owner, "0.00");
  const decimal = (amount: string) => new Prisma.Decimal(amount);
  const input = { customerId: data.customer.id, supplierId: null, kind: "ORDER_ADVANCE" as const,
    origin: "CASH" as const, amount: decimal("18"), requestKey: randomUUID(), reference: "Customer order 101" };
  const [customerPosition, replay] = await Promise.all([
    prisma.$transaction(tx => openPartyPosition(tx, actor, input)),
    prisma.$transaction(tx => openPartyPosition(tx, actor, input)),
  ]);
  expect(replay).toBe(customerPosition);
  await expect(prisma.$transaction(tx => openPartyPosition(tx, actor, { ...input, customerId: foreign.customer.id, requestKey: randomUUID() })))
    .rejects.toThrow("POSITION_PARTY");
  await expect(prisma.$transaction(tx => openPartyPosition(tx, { storeId, userId: data.cashier.id }, input))).rejects.toThrow("POSITION_FORBIDDEN");
  const supplierPosition = await prisma.$transaction(tx => openPartyPosition(tx, actor, {
    customerId: null, supplierId: data.supplier.id, kind: "ORDER_ADVANCE", origin: "BANK",
    amount: decimal("7"), requestKey: randomUUID(), reference: "Supplier order 102",
  }));
  signIn(data.owner);
  const sale = await completeSale(randomUUID(), [{ productId: data.product.id, quantity: 2 }], "CREDIT", data.customer.id);
  if (!sale.success) throw new Error(sale.error);
  await expectRedirect(createPurchase(formData({
    supplierId: data.supplier.id, invoiceNumber: "AVANS-TEST", paymentChannel: "BANK_TRANSFER", paidAmount: "0",
    idempotencyKey: randomUUID(),
    items: JSON.stringify([{ productId: data.product.id, quantity: "1", unitCost: "10", vatRate: "20", priceIncludesVat: false }]),
  })), /purchases\?created=/);
  const purchase = await prisma.purchase.findFirstOrThrow({ where: { storeId } });
  const offset = (positionId: string, documentId: string, amount: string) =>
    prisma.$transaction(tx => applyPartyPosition(tx, actor, { positionId, documentId, amount: decimal(amount), requestKey: randomUUID() }));
  const firstOffset = await offset(customerPosition, sale.saleId, "5");
  const finalOffset = await offset(customerPosition, sale.saleId, "13");
  const supplierOffset = await offset(supplierPosition, purchase.id, "7");
  await expect(offset(customerPosition, sale.saleId, "0.01")).rejects.toThrow("POSITION_AVAILABLE");
  const result = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(result.customers.actual.toFixed(2)).toBe("7.00");
  expect(result.suppliers.actual.toFixed(2)).toBe("5.00");
  expect(result.positionControls.every(control => control.actual.isZero() && control.difference.isZero())).toBe(true);
  expect(result.cash.toFixed(2)).toBe("18.00");
  expect(result.bank.toFixed(2)).toBe("-7.00");
  expect(result.journalDifference.toFixed(2)).toBe("0.00");
  const item = await prisma.saleItem.findFirstOrThrow({ where: { saleId: sale.saleId } });
  await expectRedirect(submitReturn(formData({ saleId: sale.saleId, returnVersion: "0", saleItemId: item.id,
    [`quantity_${item.id}`]: "1" })), "/sales/history?error=positionOffset");
  const reverse = { eventId: finalOffset, requestKey: randomUUID() };
  const reversal = await prisma.$transaction(tx => reversePartyPosition(tx, actor, reverse));
  expect(await prisma.$transaction(tx => reversePartyPosition(tx, actor, reverse))).toBe(reversal);
  expect(remainingPosition(await prisma.partyPositionEvent.findMany({ where: { positionId: customerPosition } })).toFixed(2)).toBe("13.00");
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } })).balance.toFixed(2)).toBe("20.00");
  await prisma.$transaction(tx => reversePartyPosition(tx, actor, { eventId: firstOffset, requestKey: randomUUID() }));
  await expectRedirect(recordCustomerPayment(formData({
    customerId: data.customer.id, documentId: sale.saleId, amount: "25.00", method: "CASH", idempotencyKey: randomUUID(), note: "Settled posted sale",
  })), `/customers/${data.customer.id}?payment=1`);
  await expectRedirect(submitReturn(formData({ saleId: sale.saleId, returnVersion: "0", saleItemId: item.id,
    [`quantity_${item.id}`]: "1" })), /\?reversed=/);
  const classifiedReturn = await prisma.partyPosition.findFirstOrThrow({ where: { storeId, kind: "RETURN", origin: "RETURN_DOCUMENT" } });
  expect(classifiedReturn.amount.toFixed(2)).toBe("12.50");
  const after = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(after.customers.actual.isZero()).toBe(true);
  expect(after.positionControls.find(row => row.code === "329")?.actual.toFixed(2)).toBe("12.50");
  expect(after.positionControls.find(row => row.code === "340")?.actual.toFixed(2)).toBe("18.00");
  expect(after.positionControls.every(row => row.difference.isZero())).toBe(true);
  expect(after.cash.toFixed(2)).toBe("43.00");
  const settle = { positionId: classifiedReturn.id, amount: decimal("2.50"), channel: "CASH" as const, requestKey: randomUUID() };
  const [paid, repeated] = await Promise.all([
    prisma.$transaction(tx => settlePartyPosition(tx, actor, settle)),
    prisma.$transaction(tx => settlePartyPosition(tx, actor, settle)),
  ]);
  expect(paid).toBe(repeated);
  const paidResult = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(paidResult.cash.toFixed(2)).toBe("40.50");
  expect(paidResult.positionControls.find(row => row.code === "329")?.actual.toFixed(2)).toBe("10.00");
  await prisma.$transaction(tx => reversePartyPosition(tx, actor, { eventId: paid, requestKey: randomUUID() }));
  const restored = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(restored.cash.toFixed(2)).toBe("43.00");
  expect(restored.positionControls.find(row => row.code === "329")?.actual.toFixed(2)).toBe("12.50");
  expect(restored.positionControls.every(row => row.difference.isZero())).toBe(true);

  const purchaseItem = await prisma.purchaseItem.findFirstOrThrow({ where: { purchaseId: purchase.id } });
  const supplierReturn = { supplierId: data.supplier.id, itemId: purchaseItem.id, quantity: "1", reference: "RET-AVANS" };
  await expect(returnToSupplier(data.owner, supplierReturn)).rejects.toThrow("REVERSE_POSITION_OFFSET_FIRST");
  await prisma.$transaction(tx => reversePartyPosition(tx, actor, { eventId: supplierOffset, requestKey: randomUUID() }));
  await expectRedirect(recordSupplierPayment(formData({
    supplierId: data.supplier.id, documentId: purchase.id, amount: "12", method: "BANK_TRANSFER",
    idempotencyKey: randomUUID(),
  })), `/suppliers/${data.supplier.id}?payment=1`);
  const excess = { customerId: null, supplierId: data.supplier.id, kind: "EXCESS" as const, origin: "BANK" as const,
    amount: decimal("5"), requestKey: randomUUID(), reference: "Reviewed supplier overpayment" };
  await prisma.$transaction(tx => openPartyPosition(tx, actor, excess));
  await returnToSupplier(data.owner, supplierReturn);
  const afterSupplier = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(afterSupplier.suppliers.actual.toFixed(2)).toBe("0.00");
  expect(afterSupplier.positionControls.find(row => row.code === "127")?.actual.toFixed(2)).toBe("17.00");
  expect(afterSupplier.positionControls.find(row => row.code === "159")?.actual.toFixed(2)).toBe("7.00");
  expect(afterSupplier.bank.toFixed(2)).toBe("-24.00");
  expect(afterSupplier.positionControls.every(row => row.difference.isZero())).toBe(true);
  expect(afterSupplier.stock.difference.toFixed(2)).toBe("0.00");
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(new Date());
  const range = `http://localhost/accounting/trial-balance?from=${day}&to=${day}`;
  const trial = await (await exportTrialBalance(new Request(range))).text();
  const ledger = await (await exportBook(new Request(range + "&book=ledger"))).text();
  expect(trial.split("\r\n").find(row => row.startsWith('"127";'))).toMatch(/;17,00$/);
  expect(ledger.split("\r\n").filter(row => row.includes(';"329";')).at(-1)).toMatch(/;-12,50$/);
  const positionCount = await prisma.partyPosition.count({ where: { storeId } });
  await prisma.store.update({ where: { id: storeId }, data: { accountingClosedBefore: new Date(Date.now() + 60_000) } });
  await expect(prisma.$transaction(tx => openPartyPosition(tx, actor, { ...excess, requestKey: randomUUID() })))
    .rejects.toThrow("ACCOUNTING_PERIOD_CLOSED");
  expect(await prisma.partyPosition.count({ where: { storeId } })).toBe(positionCount);
});

it("PostgreSQL rejects customer collection and supplier payment from negative trade balances without financial writes", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.customer.update({ where: { id: data.customer.id }, data: { balance: "-10.00" } });
  await prisma.supplier.update({ where: { id: data.supplier.id }, data: { balance: "-10.00" } });
  signIn(data.owner);

  for (const method of ["CASH", "CARD"]) {
    await expectRedirect(recordCustomerPayment(formData({
      customerId: data.customer.id, amount: "5.00", method, idempotencyKey: randomUUID(),
    })), `/customers/${data.customer.id}?error=balance`);
  }
  for (const method of ["CASH", "BANK_TRANSFER", "DEBIT_CARD", "CREDIT_CARD"]) {
    await expectRedirect(recordSupplierPayment(formData({
      supplierId: data.supplier.id, amount: "5.00", method, idempotencyKey: randomUUID(),
    })), `/suppliers/${data.supplier.id}?error=balance`);
  }

  expect((await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } })).balance.toFixed(2)).toBe("-10.00");
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } })).balance.toFixed(2)).toBe("-10.00");
  expect(await prisma.customerLedgerEntry.count({ where: { storeId, type: "PAYMENT" } })).toBe(0);
  expect(await prisma.supplierLedgerEntry.count({ where: { storeId, type: "PAYMENT" } })).toBe(0);
  expect(await prisma.cashMovement.count({ where: { storeId } })).toBe(0);
  expect(await prisma.journalEntry.count({ where: { storeId } })).toBe(0);
});

it("PostgreSQL keeps suppliers with balances or pending orders active until resolved", async () => {
  const data = await createFixture();
  const foreign = await createFixture();
  const storeId = data.store.id;
  signIn(data.owner);
  const request = () => archiveSupplier(formData({ supplierId: data.supplier.id }));
  await prisma.supplier.update({ where: { id: data.supplier.id }, data: { balance: "8.00" } });
  await expectRedirect(request(), "/suppliers?error=open-balance");
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } })).active).toBe(true);
  await prisma.supplier.update({ where: { id: data.supplier.id }, data: { balance: "0.00" } });
  const order = await prisma.procurementOrder.create({
    data: { storeId, supplierId: data.supplier.id, reference: "SYNTHETIC-PENDING-" + randomUUID(), status: "APPROVED" },
  });
  await expectRedirect(request(), "/suppliers?error=open-orders");
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } })).active).toBe(true);
  await prisma.procurementOrder.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
  await expectRedirect(request(), "/suppliers?archived=1");
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } })).active).toBe(false);
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: foreign.supplier.id } })).active).toBe(true);
  expect(await prisma.supplierLedgerEntry.count({ where: { storeId } })).toBe(0);
});

it("PostgreSQL lists and restores archived customers without changing financial history or crossing stores", async () => {
  const data = await createFixture();
  const foreign = await createFixture();
  const { archiveCustomer, restoreCustomer } = await import("@/app/(workspace)/customers/actions");
  const { id: customerId } = data.customer;
  const { id: storeId } = data.store;
  const snapshot = async () => ({
    customer: await prisma.customer.findUniqueOrThrow({ where: { id: customerId }, select: { name: true, balance: true, creditLimit: true, active: true, creditPolicy: true } }),
    ledger: await prisma.customerLedgerEntry.findMany({ where: { storeId, customerId }, orderBy: { id: "asc" } }),
    cash: await prisma.cashMovement.count({ where: { storeId } }),
    journals: await prisma.journalEntry.count({ where: { storeId } }),
  });
  await prisma.customer.update({ where: { id: customerId }, data: { balance: "45.00", creditLimit: "100.00" } });
  await prisma.customerLedgerEntry.create({ data: { storeId, customerId, userId: data.owner.id, type: "OPENING", amount: "45.00", balanceAfter: "45.00" } });
  await prisma.customer.update({ where: { id: foreign.customer.id }, data: { active: false } });
  const before = await snapshot();
  signIn(data.owner);
  const directory = async (tab?: string, q?: string) => textContent(await CustomersPage({ searchParams: Promise.resolve({ tab, q }) }));
  expect(await directory()).toContain(data.customer.name);
  await expectRedirect(archiveCustomer(formData({ customerId })), `/customers/${customerId}?archived=1`);
  expect(await snapshot()).toEqual({ ...before, customer: { ...before.customer, active: false } });
  expect(await directory()).not.toContain(data.customer.name);
  expect(await directory("archived")).toContain(data.customer.name);
  expect(await directory("all")).toContain(data.customer.name);
  expect(await directory("archived")).not.toContain(foreign.customer.name);
  expect(await directory("archived", "no-match-for-archive")).not.toContain(data.customer.name);
  const foreignBefore = await prisma.customer.findUniqueOrThrow({ where: { id: foreign.customer.id } });
  await expectRedirect(restoreCustomer(formData({ customerId: foreign.customer.id })), "/customers?tab=archived&error=notfound");
  expect(await prisma.customer.findUniqueOrThrow({ where: { id: foreign.customer.id } })).toEqual(foreignBefore);
  signIn(data.cashier);
  await expectRedirect(restoreCustomer(formData({ customerId })), "/");
  signIn(data.manager);
  await expectRedirect(restoreCustomer(formData({ customerId })), `/customers/${customerId}?restored=1`);
  expect(await snapshot()).toEqual(before);
  await expectRedirect(restoreCustomer(formData({ customerId })), "/customers?tab=archived&error=notfound");
  expect(await snapshot()).toEqual(before);
  expect(await directory("archived")).not.toContain(data.customer.name);
  expect(await directory()).toContain(data.customer.name);
});

it("PostgreSQL rejects a second supplier payment exceeding a linked purchase document", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  const actor = { storeId, userId: data.owner.id };
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  const purchase = await prisma.purchase.create({ data: {
    storeId, supplierId: data.supplier.id, userId: data.owner.id, total: "10.00",
  } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, storeId);
    await tx.supplier.update({ where: { id: data.supplier.id }, data: { balance: "20.00" } });
    await tx.supplierLedgerEntry.createMany({ data: [
      { storeId, supplierId: data.supplier.id, type: "OPENING", amount: "10.00", balanceAfter: "10.00" },
      { storeId, supplierId: data.supplier.id, purchaseId: purchase.id, type: "PURCHASE", amount: "10.00", balanceAfter: "20.00" },
    ] });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Other supplier opening", sourceType: "OPENING_BALANCE",
      idempotencyKey: `SUPPLIER-DOC-OTHER:${purchase.id}`,
      lines: [{ accountCode: "500", debit: "10.00" }, { accountCode: "320", credit: "10.00" }],
    });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Linked supplier purchase", sourceType: "PURCHASE", sourceId: purchase.id,
      idempotencyKey: `SUPPLIER-DOC-PURCHASE:${purchase.id}`,
      lines: [{ accountCode: "153", debit: "10.00" }, { accountCode: "320", credit: "10.00" }],
    });
  });
  signIn(data.owner);
  const request = () => recordSupplierPayment(formData({
    supplierId: data.supplier.id, documentId: purchase.id,
    amount: "8.00", method: "BANK_TRANSFER", idempotencyKey: randomUUID(),
  }));
  const outcome = await Promise.allSettled([request(), request()]);
  const redirects = outcome.map(result => result.status === "rejected" ? String(result.reason) : "fulfilled").sort();
  expect(redirects).toEqual([
    `Error: NEXT_REDIRECT:/suppliers/${data.supplier.id}?error=balance`,
    `Error: NEXT_REDIRECT:/suppliers/${data.supplier.id}?payment=1`,
  ].sort());
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } })).balance.toFixed(2)).toBe("12.00");
  expect(await prisma.supplierLedgerEntry.count({ where: { storeId, purchaseId: purchase.id, type: "PAYMENT" } })).toBe(1);
});

it("PostgreSQL serializes concurrent supplier payment retries without double ledger posting", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  const actor = { storeId, userId: data.owner.id };
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, storeId);
    await tx.supplier.update({ where: { id: data.supplier.id }, data: { balance: "20.00" } });
    await tx.supplierLedgerEntry.create({ data: {
      storeId, supplierId: data.supplier.id, type: "OPENING",
      amount: "20.00", balanceAfter: "20.00", note: "Concurrent payment fixture",
    } });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Concurrent supplier opening", sourceType: "OPENING_BALANCE",
      idempotencyKey: `CONCURRENT-SUPPLIER-PAYMENT:${data.supplier.id}`,
      lines: [{ accountCode: "500", debit: "20.00" }, { accountCode: "320", credit: "20.00" }],
    });
  });
  signIn(data.owner);
  const key = randomUUID();
  const request = () => recordSupplierPayment(formData({
    supplierId: data.supplier.id, amount: "12.00", method: "BANK_TRANSFER",
    idempotencyKey: key, note: "Same supplier payment retried at once",
  }));
  const outcome = await Promise.allSettled([request(), request()]);
  expect(outcome).toHaveLength(2);
  for (const result of outcome) {
    expect(result.status).toBe("rejected");
    if (result.status === "rejected") expect(String(result.reason)).toContain(`NEXT_REDIRECT:/suppliers/${data.supplier.id}?payment=1`);
  }
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } })).balance.toFixed(2)).toBe("8.00");
  expect(await prisma.supplierLedgerEntry.count({ where: { storeId, supplierId: data.supplier.id, type: "PAYMENT" } })).toBe(1);
  expect(await prisma.journalEntry.count({ where: { storeId, sourceType: "SUPPLIER_PAYMENT" } })).toBe(1);
  expect(await prisma.auditEvent.count({ where: { storeId, action: "SUPPLIER_PAYMENT" } })).toBe(1);
  const reconciled = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(reconciled.suppliers.difference.toFixed(2)).toBe("0.00");
});

it("PostgreSQL positive payment channels independent ledger journals and replay", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  const actor = { storeId, userId: data.owner.id };
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, storeId);
    await tx.customer.update({ where: { id: data.customer.id }, data: { balance: "10.00" } });
    await tx.customerLedgerEntry.create({ data: {
      storeId, customerId: data.customer.id, type: "OPENING", amount: "10.00", balanceAfter: "10.00",
      note: "Positive customer trade opening balance",
    } });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Positive customer trade opening", sourceType: "OPENING_BALANCE",
      idempotencyKey: `POSITIVE-CUSTOMER-PAYMENT:${data.customer.id}`,
      lines: [{ accountCode: "120", debit: "10.00" }, { accountCode: "500", credit: "10.00" }],
    });
    await tx.supplier.update({ where: { id: data.supplier.id }, data: { balance: "20.00" } });
    await tx.supplierLedgerEntry.create({ data: {
      storeId, supplierId: data.supplier.id, type: "OPENING", amount: "20.00", balanceAfter: "20.00",
      note: "Positive supplier trade opening balance",
    } });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Positive supplier trade opening", sourceType: "OPENING_BALANCE",
      idempotencyKey: `POSITIVE-SUPPLIER-PAYMENT:${data.supplier.id}`,
      lines: [{ accountCode: "500", debit: "20.00" }, { accountCode: "320", credit: "20.00" }],
    });
  });

  await openTill(data.owner, "0.00");
  signIn(data.owner);
  const snapshot = async () => ({
    customerLedger: await prisma.customerLedgerEntry.count({ where: { storeId } }),
    supplierLedger: await prisma.supplierLedgerEntry.count({ where: { storeId } }),
    cashMovements: await prisma.cashMovement.count({ where: { storeId } }),
    journals: await prisma.journalEntry.count({ where: { storeId } }),
    journalLines: await prisma.journalLine.count({ where: { journalEntry: { storeId } } }),
    audits: await prisma.auditEvent.count({ where: { storeId } }),
  });
  const applyAndReplay = async (action: Promise<unknown>, replay: () => Promise<unknown>, destination: string) => {
    await expectRedirect(action, destination);
    const afterFirst = await snapshot();
    await expectRedirect(replay(), destination);
    expect(await snapshot()).toEqual(afterFirst);
  };

  const customerCash = formData({ customerId: data.customer.id, amount: "5.00", method: "CASH", note: "Positive cash collection", idempotencyKey: randomUUID() });
  await applyAndReplay(recordCustomerPayment(customerCash), () => recordCustomerPayment(customerCash), `/customers/${data.customer.id}?payment=1`);
  const customerCard = formData({ customerId: data.customer.id, amount: "5.00", method: "CARD", note: "Positive card collection", idempotencyKey: randomUUID() });
  await applyAndReplay(recordCustomerPayment(customerCard), () => recordCustomerPayment(customerCard), `/customers/${data.customer.id}?payment=1`);

  const supplierChannels = ["CASH", "BANK_TRANSFER", "DEBIT_CARD", "CREDIT_CARD"] as const;
  for (const channel of supplierChannels) {
    const payment = formData({ supplierId: data.supplier.id, amount: "5.00", method: channel, note: `Positive ${channel} payment`, idempotencyKey: randomUUID() });
    await applyAndReplay(recordSupplierPayment(payment), () => recordSupplierPayment(payment), `/suppliers/${data.supplier.id}?payment=1`);
  }

  const customer = await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } });
  const supplier = await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } });
  expect(customer.balance.toFixed(2)).toBe("0.00");
  expect(supplier.balance.toFixed(2)).toBe("0.00");

  const customerPayments = await prisma.customerLedgerEntry.findMany({
    where: { storeId, customerId: data.customer.id, type: "PAYMENT" },
    select: { id: true, amount: true, balanceAfter: true, method: true },
  });
  customerPayments.sort((left, right) => (left.method === "CASH" ? -1 : 1) - (right.method === "CASH" ? -1 : 1));
  expect(customerPayments.map(entry => ({ method: entry.method, amount: entry.amount.toFixed(2), balanceAfter: entry.balanceAfter.toFixed(2) })))
    .toEqual([
      { method: "CASH", amount: "-5.00", balanceAfter: "5.00" },
      { method: "CARD", amount: "-5.00", balanceAfter: "0.00" },
    ]);

  const supplierPayments = await prisma.supplierLedgerEntry.findMany({
    where: { storeId, supplierId: data.supplier.id, type: "PAYMENT" },
    select: { id: true, amount: true, balanceAfter: true, method: true, paymentChannel: true },
  });
  const channelOrder = new Map(supplierChannels.map((channel, index) => [channel, index]));
  supplierPayments.sort((left, right) => channelOrder.get(left.paymentChannel!)! - channelOrder.get(right.paymentChannel!)!);
  expect(supplierPayments.map(entry => ({ channel: entry.paymentChannel, method: entry.method, amount: entry.amount.toFixed(2), balanceAfter: entry.balanceAfter.toFixed(2) })))
    .toEqual([
      { channel: "CASH", method: "CASH", amount: "-5.00", balanceAfter: "15.00" },
      { channel: "BANK_TRANSFER", method: null, amount: "-5.00", balanceAfter: "10.00" },
      { channel: "DEBIT_CARD", method: "CARD", amount: "-5.00", balanceAfter: "5.00" },
      { channel: "CREDIT_CARD", method: "CARD", amount: "-5.00", balanceAfter: "0.00" },
    ]);

  const customerJournals = await prisma.journalEntry.findMany({ where: { storeId, sourceType: "CUSTOMER_PAYMENT" }, include: { lines: { include: { account: true } } } });
  expect(customerJournals).toHaveLength(2);
  for (const payment of customerPayments) {
    const journal = customerJournals.find(entry => entry.sourceId === payment.id);
    expect(journal).toBeDefined();
    expect(journal?.status).toBe("POSTED");
    const lines = journal?.lines ?? [];
    const expectedCodes = payment.method === "CASH" ? ["100", "120"] : ["108", "120"];
    expect(lines).toHaveLength(2);
    expect(lines.map(line => line.account.code).sort()).toEqual(expectedCodes.sort());
    expect(lines.every(line => line.account.storeId === storeId)).toBe(true);
    expect(lines.reduce((sum, line) => sum.add(line.debit), new Prisma.Decimal(0)).toFixed(2)).toBe("5.00");
    expect(lines.reduce((sum, line) => sum.add(line.credit), new Prisma.Decimal(0)).toFixed(2)).toBe("5.00");
    expect(Object.fromEntries(lines.map(line => [line.account.code, [line.debit.toFixed(2), line.credit.toFixed(2)] ])))
      .toEqual(payment.method === "CASH"
        ? { "100": ["5.00", "0.00"], "120": ["0.00", "5.00"] }
        : { "108": ["5.00", "0.00"], "120": ["0.00", "5.00"] });
  }

  const supplierJournals = await prisma.journalEntry.findMany({ where: { storeId, sourceType: "SUPPLIER_PAYMENT" }, include: { lines: { include: { account: true } } } });
  expect(supplierJournals).toHaveLength(4);
  const supplierAccounts = { CASH: "100", BANK_TRANSFER: "102", DEBIT_CARD: "102", CREDIT_CARD: "300.01" } as const;
  for (const payment of supplierPayments) {
    const journal = supplierJournals.find(entry => entry.sourceId === payment.id);
    expect(journal).toBeDefined();
    expect(journal?.status).toBe("POSTED");
    const lines = journal?.lines ?? [];
    expect(lines).toHaveLength(2);
    expect(lines.map(line => line.account.code).sort()).toEqual(["320", supplierAccounts[payment.paymentChannel!]].sort());
    expect(lines.every(line => line.account.storeId === storeId)).toBe(true);
    expect(lines.reduce((sum, line) => sum.add(line.debit), new Prisma.Decimal(0)).toFixed(2)).toBe("5.00");
    expect(lines.reduce((sum, line) => sum.add(line.credit), new Prisma.Decimal(0)).toFixed(2)).toBe("5.00");
    expect(Object.fromEntries(lines.map(line => [line.account.code, [line.debit.toFixed(2), line.credit.toFixed(2)] ])))
      .toEqual({ "320": ["5.00", "0.00"], [supplierAccounts[payment.paymentChannel!]]: ["0.00", "5.00"] });
  }

  const customerAudits = await prisma.auditEvent.findMany({ where: { storeId, action: "CUSTOMER_PAYMENT" }, select: { action: true, actorUserId: true, details: true } });
  expect(customerAudits).toHaveLength(2);
  expect(customerAudits.every(event => event.action === "CUSTOMER_PAYMENT")).toBe(true);
  expect(customerAudits.map(event => JSON.parse(event.details!)).sort((left, right) => left.method.localeCompare(right.method)))
    .toEqual(customerPayments.map(entry => ({ entryId: entry.id, customerId: data.customer.id, method: entry.method, amount: "5.00" })).sort((left, right) => String(left.method).localeCompare(String(right.method))));
  expect(customerAudits.every(event => event.actorUserId === data.owner.id)).toBe(true);

  const supplierAudits = await prisma.auditEvent.findMany({ where: { storeId, action: "SUPPLIER_PAYMENT" }, select: { action: true, actorUserId: true, details: true } });
  expect(supplierAudits).toHaveLength(4);
  expect(supplierAudits.every(event => event.action === "SUPPLIER_PAYMENT")).toBe(true);
  expect(supplierAudits.map(event => JSON.parse(event.details!)).sort((left, right) => left.channel.localeCompare(right.channel)))
    .toEqual(supplierPayments.map(entry => ({ entryId: entry.id, supplierId: data.supplier.id, channel: entry.paymentChannel, amount: "5.00" })).sort((left, right) => String(left.channel).localeCompare(String(right.channel))));
  expect(supplierAudits.every(event => event.actorUserId === data.owner.id)).toBe(true);

  const customerMovements = await prisma.cashMovement.findMany({ where: { storeId, type: "CUSTOMER_PAYMENT" }, select: { method: true, amount: true, customerLedgerEntryId: true } });
  expect(customerMovements.map(movement => ({ method: movement.method, amount: movement.amount.toFixed(2), entryId: movement.customerLedgerEntryId })))
    .toEqual(expect.arrayContaining(customerPayments.map(entry => ({ method: entry.method, amount: "5.00", entryId: entry.id }))));
  expect(customerMovements).toHaveLength(2);

  const supplierMovements = await prisma.cashMovement.findMany({ where: { storeId, type: "SUPPLIER_PAYMENT" }, select: { method: true, amount: true, supplierLedgerEntryId: true } });
  const cashSupplierPayment = supplierPayments.find(entry => entry.paymentChannel === "CASH")!;
  expect(supplierMovements.map(movement => ({ method: movement.method, amount: movement.amount.toFixed(2), supplierLedgerEntryId: movement.supplierLedgerEntryId })))
    .toEqual([{ method: "CASH", amount: "-5.00", supplierLedgerEntryId: cashSupplierPayment.id }]);

  const result = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(result.customers.actual.toFixed(2)).toBe("0.00");
  expect(result.customers.accounting.toFixed(2)).toBe("0.00");
  expect(result.customers.difference.toFixed(2)).toBe("0.00");
  expect(result.suppliers.actual.toFixed(2)).toBe("0.00");
  expect(result.suppliers.accounting.toFixed(2)).toBe("0.00");
  expect(result.suppliers.difference.toFixed(2)).toBe("0.00");
  expect(result.cash.toFixed(2)).toBe("0.00");
  expect(result.bank.toFixed(2)).toBe("-10.00");
  expect(result.pos.toFixed(2)).toBe("5.00");
  expect(result.journalDifference.toFixed(2)).toBe("0.00");
  expect(result.invalidJournalCount).toBe(0);
});

it("PostgreSQL keeps an explicit customer order advance separate from a negative trade balance", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  const actor = { storeId, userId: data.owner.id };
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, storeId);
    await tx.customer.update({ where: { id: data.customer.id }, data: { balance: "-10.00" } });
    await tx.customerLedgerEntry.create({ data: {
      storeId, customerId: data.customer.id, type: "OPENING", amount: "-10.00", balanceAfter: "-10.00",
      note: "Negative trade opening balance",
    } });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Negative customer trade opening", sourceType: "OPENING_BALANCE",
      idempotencyKey: `NEGATIVE-CUSTOMER-TRADE:${data.customer.id}`,
      lines: [{ accountCode: "500", debit: "10.00" }, { accountCode: "120", credit: "10.00" }],
    });
  });

  const ledgerBefore = await prisma.customerLedgerEntry.findMany({
    where: { storeId, customerId: data.customer.id }, orderBy: { id: "asc" },
    select: { type: true, amount: true, balanceAfter: true, note: true },
  });
  const input = {
    customerId: data.customer.id, supplierId: null, kind: "ORDER_ADVANCE" as const, origin: "BANK" as const,
    amount: new Prisma.Decimal("7.00"), requestKey: randomUUID(), reference: "NEGATIVE-TRADE-ADVANCE",
  };

  const positionId = await prisma.$transaction(tx => openPartyPosition(tx, actor, input));

  expect(await prisma.partyPosition.count({ where: { id: positionId, kind: "ORDER_ADVANCE", customerId: data.customer.id } })).toBe(1);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } })).balance.toFixed(2)).toBe("-10.00");
  const result = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(result.customers.actual.toFixed(2)).toBe("-10.00");
  expect(result.customers.accounting.toFixed(2)).toBe("-10.00");
  expect(result.customers.difference.toFixed(2)).toBe("0.00");
  expect(result.positionControls.find(row => row.code === "340")).toMatchObject({
    actual: new Prisma.Decimal("7.00"),
    difference: new Prisma.Decimal("0.00"),
  });
  expect(result.positionControls.find(row => row.code === "329")).toMatchObject({
    actual: new Prisma.Decimal("0.00"),
    difference: new Prisma.Decimal("0.00"),
  });
  expect(result.bank.toFixed(2)).toBe("7.00");
  expect(result.journalDifference.toFixed(2)).toBe("0.00");
  expect(result.invalidJournalCount).toBe(0);

  const journal = await prisma.journalEntry.findFirstOrThrow({
    where: { storeId, sourceType: "MANUAL", reference: input.reference },
    include: { lines: { include: { account: true } } },
  });
  expect(Object.fromEntries(journal.lines.map(line => [line.account.code, line.debit.minus(line.credit).toFixed(2)])))
    .toEqual({ "102": "7.00", "340": "-7.00" });
  const eventCount = await prisma.partyPositionEvent.count({ where: { positionId } });
  const journalCount = await prisma.journalEntry.count({ where: { storeId, sourceType: "MANUAL", reference: input.reference } });
  expect(await prisma.$transaction(tx => openPartyPosition(tx, actor, input))).toBe(positionId);
  expect(await prisma.partyPositionEvent.count({ where: { positionId } })).toBe(eventCount);
  expect(await prisma.journalEntry.count({ where: { storeId, sourceType: "MANUAL", reference: input.reference } })).toBe(journalCount);
  expect(await prisma.customerLedgerEntry.findMany({
    where: { storeId, customerId: data.customer.id }, orderBy: { id: "asc" },
    select: { type: true, amount: true, balanceAfter: true, note: true },
  })).toEqual(ledgerBefore);
});

it("PostgreSQL keeps an explicit supplier order advance separate from a negative trade balance", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  const actor = { storeId, userId: data.owner.id };
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, storeId);
    await tx.supplier.update({ where: { id: data.supplier.id }, data: { balance: "-10.00" } });
    await tx.supplierLedgerEntry.create({ data: {
      storeId, supplierId: data.supplier.id, type: "OPENING", amount: "-10.00", balanceAfter: "-10.00",
      note: "Negative trade opening balance",
    } });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Negative supplier trade opening", sourceType: "OPENING_BALANCE",
      idempotencyKey: `NEGATIVE-SUPPLIER-TRADE:${data.supplier.id}`,
      lines: [{ accountCode: "320", debit: "10.00" }, { accountCode: "500", credit: "10.00" }],
    });
  });

  const ledgerBefore = await prisma.supplierLedgerEntry.findMany({
    where: { storeId, supplierId: data.supplier.id }, orderBy: { id: "asc" },
    select: { type: true, amount: true, balanceAfter: true, note: true },
  });
  const input = {
    customerId: null, supplierId: data.supplier.id, kind: "ORDER_ADVANCE" as const, origin: "BANK" as const,
    amount: new Prisma.Decimal("7.00"), requestKey: randomUUID(), reference: "NEGATIVE-SUPPLIER-ADVANCE",
  };

  const positionId = await prisma.$transaction(tx => openPartyPosition(tx, actor, input));

  expect(await prisma.partyPosition.count({ where: { id: positionId, kind: "ORDER_ADVANCE", supplierId: data.supplier.id } })).toBe(1);
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } })).balance.toFixed(2)).toBe("-10.00");
  const result = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(result.suppliers.actual.toFixed(2)).toBe("-10.00");
  expect(result.suppliers.accounting.toFixed(2)).toBe("-10.00");
  expect(result.suppliers.difference.toFixed(2)).toBe("0.00");
  expect(result.positionControls.find(row => row.code === "159")).toMatchObject({
    actual: new Prisma.Decimal("7.00"),
    difference: new Prisma.Decimal("0.00"),
  });
  expect(result.positionControls.find(row => row.code === "127")).toMatchObject({
    actual: new Prisma.Decimal("0.00"),
    difference: new Prisma.Decimal("0.00"),
  });
  expect(result.bank.toFixed(2)).toBe("-7.00");
  expect(result.journalDifference.toFixed(2)).toBe("0.00");
  expect(result.invalidJournalCount).toBe(0);

  const journal = await prisma.journalEntry.findFirstOrThrow({
    where: { storeId, sourceType: "MANUAL", reference: input.reference },
    include: { lines: { include: { account: true } } },
  });
  expect(Object.fromEntries(journal.lines.map(line => [line.account.code, line.debit.minus(line.credit).toFixed(2)])))
    .toEqual({ "102": "-7.00", "159": "7.00" });
  const eventCount = await prisma.partyPositionEvent.count({ where: { positionId } });
  const journalCount = await prisma.journalEntry.count({ where: { storeId, sourceType: "MANUAL", reference: input.reference } });
  expect(await prisma.$transaction(tx => openPartyPosition(tx, actor, input))).toBe(positionId);
  expect(await prisma.partyPositionEvent.count({ where: { positionId } })).toBe(eventCount);
  expect(await prisma.journalEntry.count({ where: { storeId, sourceType: "MANUAL", reference: input.reference } })).toBe(journalCount);
  expect(await prisma.supplierLedgerEntry.findMany({
    where: { storeId, supplierId: data.supplier.id }, orderBy: { id: "asc" },
    select: { type: true, amount: true, balanceAfter: true, note: true },
  })).toEqual(ledgerBefore);
});

it("PostgreSQL classifies a return credit from a negative pre-existing customer balance without absorbing the legacy deficit", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  const actor = { storeId, userId: data.owner.id };
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, storeId);
    await tx.customer.update({ where: { id: data.customer.id }, data: { balance: "-15.00" } });
    await tx.customerLedgerEntry.create({ data: {
      storeId, customerId: data.customer.id, type: "OPENING", amount: "-5.00", balanceAfter: "-5.00",
      note: "Negative legacy customer balance",
    } });
    await tx.customerLedgerEntry.create({ data: {
      storeId, customerId: data.customer.id, type: "SALE_RETURN", amount: "-10.00", balanceAfter: "-15.00",
      note: "Return against negative legacy balance",
    } });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Negative legacy customer balance", sourceType: "OPENING_BALANCE",
      idempotencyKey: `NEGATIVE-CUSTOMER-OPENING:${data.customer.id}`,
      lines: [{ accountCode: "500", debit: "5.00" }, { accountCode: "120", credit: "5.00" }],
    });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Negative customer return credit", sourceType: "MANUAL",
      idempotencyKey: `NEGATIVE-CUSTOMER-RETURN:${data.customer.id}`,
      lines: [{ accountCode: "500", debit: "10.00" }, { accountCode: "120", credit: "10.00" }],
    });
  });

  await prisma.$transaction(tx => classifyReturnCredit(tx, actor, {
    customerId: data.customer.id, supplierId: null, reference: "NEGATIVE-RETURN-1", reduction: new Prisma.Decimal("10.00"),
  }));

  const customer = await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } });
  const position = await prisma.partyPosition.findFirstOrThrow({ where: { storeId, origin: "RETURN_DOCUMENT", kind: "RETURN" } });
  const positionEvent = await prisma.partyPositionEvent.findFirstOrThrow({ where: { positionId: position.id, kind: "OPEN" } });
  expect(customer.balance.toFixed(2)).toBe("-5.00");
  expect(position.amount.toFixed(2)).toBe("10.00");
  expect(positionEvent.amount.toFixed(2)).toBe("10.00");
  expect((await prisma.customerLedgerEntry.aggregate({ where: { storeId, customerId: data.customer.id }, _sum: { amount: true } }))._sum.amount?.toFixed(2)).toBe("-5.00");

  const result = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(result.customers.actual.toFixed(2)).toBe("-5.00");
  expect(result.customers.difference.toFixed(2)).toBe("0.00");
  expect(result.journalDifference.toFixed(2)).toBe("0.00");
  expect(result.positionControls.find(row => row.code === "329")).toMatchObject({
    actual: new Prisma.Decimal("10.00"),
    difference: new Prisma.Decimal("0.00"),
  });
  expect(result.positionControls.find(row => row.code === "340")).toMatchObject({
    actual: new Prisma.Decimal("0.00"),
    difference: new Prisma.Decimal("0.00"),
  });
});

it("PostgreSQL helper classifies a supplier return credit of 10 over a prior negative 5 balance with exact 127 and 320 journal values", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  const actor = { storeId, userId: data.owner.id };
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, storeId);
    await tx.supplier.update({ where: { id: data.supplier.id }, data: { balance: "-15.00" } });
    await tx.supplierLedgerEntry.create({ data: {
      storeId, supplierId: data.supplier.id, type: "OPENING", amount: "-5.00", balanceAfter: "-5.00",
      note: "Negative legacy supplier balance",
    } });
    const purchase = await tx.purchase.create({ data: {
      storeId, supplierId: data.supplier.id, userId: data.owner.id, invoiceNumber: "NEGATIVE-SUPPLIER-RETURN",
      total: "10.00", paidAmount: "0.00",
    } });
    const purchaseItem = await tx.purchaseItem.create({ data: {
      purchaseId: purchase.id, productId: data.product.id, productName: data.product.name, unit: "PIECE",
      quantity: "1.000", unitCost: "10.000000", lineTotal: "10.00", vatRate: "0.00", vatAmount: "0.00",
      netAmount: "10.00", priceIncludesVat: false,
    } });
    const returnMovement = await tx.stockMovement.create({ data: {
      storeId, productId: data.product.id, userId: data.owner.id, purchaseId: purchase.id, type: "PURCHASE_RETURN",
      quantityChange: "-1.000", stockBefore: "1.000", stockAfter: "0.000", unitCost: "10.000000",
      valueBefore: "10.00", valueAfter: "0.00", valueChange: "-10.00", note: "Synthetic valid supplier return",
    } });
    await tx.supplierLedgerEntry.create({ data: {
      storeId, supplierId: data.supplier.id, purchaseId: purchase.id, type: "PURCHASE_RETURN", amount: "-10.00",
      balanceAfter: "-15.00", returnItemId: purchaseItem.id, returnMovementId: returnMovement.id,
      returnReference: "NEGATIVE-SUPPLIER-RETURN-1", returnQuantity: "1.000", returnVat: "0.00",
      note: "Supplier return against negative legacy balance",
    } });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Negative legacy supplier balance", sourceType: "OPENING_BALANCE",
      idempotencyKey: `NEGATIVE-SUPPLIER-OPENING:${data.supplier.id}`,
      lines: [{ accountCode: "320", debit: "5.00" }, { accountCode: "500", credit: "5.00" }],
    });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Negative supplier return credit", sourceType: "MANUAL",
      idempotencyKey: `NEGATIVE-SUPPLIER-RETURN:${data.supplier.id}`,
      lines: [{ accountCode: "320", debit: "10.00" }, { accountCode: "500", credit: "10.00" }],
    });
  });

  await prisma.$transaction(tx => classifyReturnCredit(tx, actor, {
    customerId: null, supplierId: data.supplier.id, reference: "NEGATIVE-SUPPLIER-RETURN-1", reduction: new Prisma.Decimal("10.00"),
  }));

  const supplier = await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } });
  const position = await prisma.partyPosition.findFirstOrThrow({ where: { storeId, origin: "RETURN_DOCUMENT", kind: "RETURN", supplierId: data.supplier.id } });
  expect(supplier.balance.toFixed(2)).toBe("-5.00");
  expect(position.amount.toFixed(2)).toBe("10.00");
  expect((await prisma.supplierLedgerEntry.aggregate({ where: { storeId, supplierId: data.supplier.id }, _sum: { amount: true } }))._sum.amount?.toFixed(2)).toBe("-5.00");

  const journal = await prisma.journalEntry.findFirstOrThrow({
    where: { storeId, sourceType: "MANUAL", reference: "NEGATIVE-SUPPLIER-RETURN-1" },
    include: { lines: { include: { account: true } } },
  });
  expect(Object.fromEntries(journal.lines.map(line => [line.account.code, line.debit.minus(line.credit).toFixed(2)])))
    .toEqual({ "127": "10.00", "320": "-10.00" });

  const result = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(result.suppliers.actual.toFixed(2)).toBe("-5.00");
  expect(result.suppliers.accounting.toFixed(2)).toBe("-5.00");
  expect(result.suppliers.difference.toFixed(2)).toBe("0.00");
  expect(result.positionControls.find(row => row.code === "127")).toMatchObject({
    actual: new Prisma.Decimal("10.00"),
    difference: new Prisma.Decimal("0.00"),
  });
  expect(result.positionControls.find(row => row.code === "159")).toMatchObject({
    actual: new Prisma.Decimal("0.00"),
    difference: new Prisma.Decimal("0.00"),
  });
  expect(result.journalDifference.toFixed(2)).toBe("0.00");
});

it("PostgreSQL opens independently classified carryovers without editing historic balances", async () => {
  const data = await createFixture();
  const actor = { storeId: data.store.id, userId: data.owner.id };
  await prisma.store.update({ where: { id: actor.storeId }, data: { accountingStatus: "PREPARING" } });
  for (const [customerId, supplierId, kind] of [
    [data.customer.id, null, "RETURN"],
    [null, data.supplier.id, "EXCESS"],
  ] as const) {
    await prisma.$transaction(tx => openPartyPosition(tx, actor, {
      customerId, supplierId, kind, origin: "OPENING", requestKey: randomUUID(),
      reference: "Reviewed opening document", amount: new Prisma.Decimal("50"),
    }));
  }
  const result = await prisma.$transaction(tx => getAccountingReconciliation(tx, actor.storeId));
  expect(result.customers.actual.isZero() && result.suppliers.actual.isZero()).toBe(true);
  expect(result.positionControls.map(row => [row.code, row.actual.toFixed(2), row.difference.toFixed(2)]))
    .toEqual([["127", "50.00", "0.00"], ["159", "0.00", "0.00"], ["329", "50.00", "0.00"], ["340", "0.00", "0.00"]]);
  expect(result.journalDifference.isZero()).toBe(true);
  expect(await prisma.cashMovement.count({ where: { storeId: actor.storeId } })).toBe(0);
});

it("PostgreSQL closes a store period once and rejects backdated journal writes", async () => {
  const data = await createFixture();
  const other = await createFixture();
  const storeId = data.store.id;
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  const close = formData({ through: "2020-01-31", confirmed: "yes", storeId: other.store.id });
  authState.session = undefined;
  await expectRedirect(closeAccountingPeriod(close), "/login");
  for (const actor of [data.manager, data.cashier]) {
    signIn(actor);
    await expectRedirect(closeAccountingPeriod(close), "/");
  }
  signIn(data.owner, data.owner.authVersion + 1);
  await expectRedirect(closeAccountingPeriod(close), "/login");
  signIn(data.owner);
  await expect(closeAccountingPeriod(formData({ through: "2020-02-31", confirmed: "yes" }))).rejects.toThrow("INVALID_ACCOUNTING_PERIOD");
  await Promise.all([closeAccountingPeriod(close), closeAccountingPeriod(close)]);
  expect(await prisma.auditEvent.count({ where: { storeId, action: "ACCOUNTING_PERIOD_CLOSED" } })).toBe(1);
  expect((await prisma.store.findUniqueOrThrow({ where: { id: storeId } })).accountingClosedBefore?.toISOString())
    .toBe("2020-01-31T21:00:00.000Z");
  const write = (target: string, entryDate: string, entryNumber: number) => prisma.journalEntry.create({
    data: { storeId: target, entryDate: new Date(entryDate), entryNumber, description: "Period lock fixture" },
  });
  await expect(write(storeId, "2020-01-31T20:59:59.999Z", 1)).rejects.toThrow("ACCOUNTING_PERIOD_CLOSED");
  await expect(write(storeId, "2020-01-31T21:00:00.000Z", 1)).resolves.toBeDefined();
  await expect(write(other.store.id, "2020-01-31T20:59:59.999Z", 1)).resolves.toBeDefined();
  expect((await prisma.store.findUniqueOrThrow({ where: { id: other.store.id } })).accountingClosedBefore).toBeNull();
  await prisma.inventory.update({ where: { productId: data.product.id }, data: { averageCost: "4", inventoryValue: "40" } });
  await expectRedirect(createPurchase(formData({
    supplierId: data.supplier.id, invoiceNumber: "CLOSED-PERIOD", invoiceDate: "2020-01-31",
    idempotencyKey: randomUUID(),
    paymentChannel: "CASH", paidAmount: "0",
    items: JSON.stringify([{ productId: data.product.id, quantity: "1", unitCost: "6", vatRate: "20", priceIncludesVat: false }]),
  })), "/purchases?error=closedPeriod");
  expect(await prisma.purchase.count({ where: { storeId } })).toBe(0);
  expect(await prisma.supplierLedgerEntry.count({ where: { storeId } })).toBe(0);
  expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } })).quantity.toString()).toBe("10");
});

it("PostgreSQL cash close rolls back unexplained or unauthorized discrepancies", async () => {
  const { owner, cashier, store } = await createFixture();
  const session = await openTill(owner);
  const form = (differenceNote = "") => formData({ sessionId: session.id, countedAmount: "90", differenceNote });
  signIn(cashier);
  await expectRedirect(closeCashSession(form("Cash count checked")), "/cash?error=difference-role");
  signIn(owner);
  await expectRedirect(closeCashSession(form()), "/cash?error=difference-note");
  expect((await prisma.cashSession.findUniqueOrThrow({ where: { id: session.id } })).closedAt).toBeNull();
  await expectRedirect(closeCashSession(form("Cash count checked")), "/cash?closed=1");
  const audit = await prisma.auditEvent.findFirstOrThrow({ where: { storeId: store.id, action: "CASH_CLOSE_DIFFERENCE" } });
  expect(JSON.parse(audit.details!)).toMatchObject({ difference: "-10.00", note: "Cash count checked" });
});

it("PostgreSQL imports require current preview and preserve stock", async () => {
  const { owner, store, product } = await createFixture();
  signIn(owner);
  const storeId = store.id, productId = product.id;
  await prisma.productBarcode.create({ data: { storeId, productId, barcode: "002123" } });
  const rows = [["002123","Test update","10,50","10"],["003123","Test insert","15","20"]];
  const preview = await importProducts(rows);
  expect(preview.saved).toBe(false);
  expect((await importProducts([rows[0],rows[0]])).preview.every(row => row.error)).toBe(true);
  await prisma.product.update({ where: { id: productId }, data: { name: "Changed after preview" } });
  const stale = await importProducts(rows, preview.token);
  expect(stale.saved).toBe(false);
  expect((await importProducts(rows, stale.token)).saved).toBe(true);
  expect((await importProducts(rows, stale.token)).saved).toBe(false);
  expect((await prisma.inventory.findUniqueOrThrow({ where: { productId } })).quantity.toString()).toBe("10");
  expect(await prisma.product.count({ where: { storeId, name: "Test insert" } })).toBe(1);
});

it("PostgreSQL imports can skip existing products and categorize new products", async () => {
  const { owner, store, product } = await createFixture();
  signIn(owner);
  const category = await prisma.category.create({
    data: { storeId: store.id, name: "Imported beverages" },
  });
  await prisma.productBarcode.create({
    data: { storeId: store.id, productId: product.id, barcode: "004123" },
  });

  const rows = [["004123", "Do not update", "99.99", "1"], ["005123", "New drink", "15.25", "20"]];
  const preview = await importProducts(rows, undefined, { categoryId: category.id, onlyNew: true });
  expect(preview.saved).toBe(false);
  expect(preview.preview[0]).toMatchObject({ skipped: true, error: "" });
  expect(preview.preview[1]).toMatchObject({ skipped: false, error: "" });

  const saved = await importProducts(rows, preview.token, { categoryId: category.id, onlyNew: true });
  expect(saved.saved).toBe(true);
  expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).name).toContain("Integration product");
  const created = await prisma.product.findFirstOrThrow({ where: { storeId: store.id, name: "New drink" } });
  expect(created.categoryId).toBe(category.id);
  expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: created.id } })).quantity.toString()).toBe("0");
});


it("PostgreSQL product import creates incomplete products as inactive with zero stock", async () => {
  const { owner, store } = await createFixture();
  signIn(owner);

  const rows = [
    ["009001", "Missing price", "", "20"],
    ["009002", "Missing VAT", "15", ""],
    ["009003", "Missing both", "", ""],
    ["009004", "Zero price", "0", "20"],
  ];

  const options = { onlyNew: true, allowIncomplete: true };
  const preview = await importProducts(rows, undefined, options);

  expect(preview.saved).toBe(false);
  expect(preview.preview.every(row => row.incomplete && !row.error)).toBe(true);

  const saved = await importProducts(rows, preview.token, options);
  expect(saved.saved).toBe(true);

  for (const [, name] of rows) {
    const product = await prisma.product.findFirstOrThrow({
      where: { storeId: store.id, name },
    });

    expect(product.active).toBe(false);

    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: product.id },
    });

    expect(inventory.quantity.toString()).toBe("0");
  }

  const audit = await prisma.auditEvent.findFirstOrThrow({
    where: { storeId: store.id, action: "PRODUCT_IMPORT" },
  });

  expect(JSON.parse(audit.details!)).toMatchObject({
    count: 4,
    inactiveCount: 4,
    onlyNew: true,
    allowIncomplete: true,
  });
});

it("PostgreSQL product import creates complete products as active", async () => {
  const { owner, store } = await createFixture();
  signIn(owner);

  const rows = [["009005", "Complete product", "12,50", "20"]];
  const options = { onlyNew: true, allowIncomplete: true };

  const preview = await importProducts(rows, undefined, options);
  expect(preview.preview[0].incomplete).toBe(false);
  expect((await importProducts(rows, preview.token, options)).saved).toBe(true);

  const product = await prisma.product.findFirstOrThrow({
    where: { storeId: store.id, name: "Complete product" },
  });

  expect(product.active).toBe(true);
  expect(product.salePrice.toString()).toBe("12.5");
  expect(product.vatRate.toString()).toBe("20");
});

it("PostgreSQL product import rejects duplicate new barcodes and invalid incomplete options", async () => {
  const { owner, store } = await createFixture();
  signIn(owner);

  const rows = [
    ["009006", "Duplicate one", "", ""],
    ["009006", "Duplicate two", "", ""],
  ];

  const options = { onlyNew: true, allowIncomplete: true };
  const preview = await importProducts(rows, undefined, options);

  expect(preview.preview.every(row => !!row.error)).toBe(true);
  expect((await importProducts(rows, preview.token, options)).saved).toBe(false);

  expect(await prisma.productBarcode.count({
    where: { storeId: store.id, barcode: "009006" },
  })).toBe(0);

  await expect(importProducts(rows, undefined, {
    onlyNew: false,
    allowIncomplete: true,
  })).rejects.toThrow("INCOMPLETE_IMPORT_REQUIRES_ONLY_NEW");
});

it("PostgreSQL product import preserves existing inactive products", async () => {
  const { owner, store, product } = await createFixture();
  signIn(owner);

  await prisma.product.update({
    where: { id: product.id },
    data: { active: false },
  });

  await prisma.productBarcode.create({
    data: {
      storeId: store.id,
      productId: product.id,
      barcode: "009007",
    },
  });

  const rows = [["009007", "Overwrite attempt", "99", "20"]];
  const options = { onlyNew: true, allowIncomplete: true };

  const preview = await importProducts(rows, undefined, options);
  expect(preview.preview[0].skipped).toBe(true);

  expect((await importProducts(rows, preview.token, options)).saved).toBe(true);

  const current = await prisma.product.findUniqueOrThrow({
    where: { id: product.id },
  });

  expect(current.active).toBe(false);
  expect(current.name).toBe(product.name);
  expect(current.salePrice.toString()).toBe(product.salePrice.toString());
});

it("PostgreSQL product import engine enforces actor and category store isolation", async () => {
  const data = await createFixture();
  const foreign = await createFixture();

  const rows = [["009008", "Unauthorized product", "15", "20"]];
  const options = { onlyNew: true };

  await expect(runProductImport(
    data.store.id, data.cashier.id, rows,
    undefined, options, data.cashier.authVersion,
  )).rejects.toThrow("PRODUCT_IMPORT_UNAUTHORIZED");

  await expect(runProductImport(
    data.store.id, foreign.owner.id, rows,
    undefined, options, foreign.owner.authVersion,
  )).rejects.toThrow("PRODUCT_IMPORT_UNAUTHORIZED");

  const category = await prisma.category.create({
    data: { storeId: foreign.store.id, name: "Foreign category" },
  });

  await expect(runProductImport(
    data.store.id, data.owner.id, rows,
    undefined, { ...options, categoryId: category.id },
    data.owner.authVersion,
  )).rejects.toThrow("INVALID_CATEGORY");

  expect(await prisma.productBarcode.count({
    where: { storeId: data.store.id, barcode: "009008" },
  })).toBe(0);
});

it("PostgreSQL product import rejects revoked sessions and old preview tokens", async () => {
  const { owner, store } = await createFixture();
  const rows = [["009009", "Revoked session product", "15", "20"]];
  const options = { onlyNew: true };

  const preview = await runProductImport(
    store.id, owner.id, rows,
    undefined, options, owner.authVersion,
  );

  await prisma.user.update({
    where: { id: owner.id },
    data: { authVersion: { increment: 1 } },
  });

  await expect(runProductImport(
    store.id, owner.id, rows,
    preview.token, options, owner.authVersion,
  )).rejects.toThrow("PRODUCT_IMPORT_UNAUTHORIZED");

  const stale = await runProductImport(
    store.id, owner.id, rows,
    preview.token, options, owner.authVersion + 1,
  );

  expect(stale.saved).toBe(false);

  expect(await prisma.productBarcode.count({
    where: { storeId: store.id, barcode: "009009" },
  })).toBe(0);
});

it("PostgreSQL monthly plans do not create cash, expense or journal records", async () => {
  const { owner, store } = await createFixture();
  signIn(owner);
  const storeId = store.id, month = "2026-12";
  const category = await prisma.expenseCategory.create({ data: { storeId, name: "Rent" } });
  const save = (fields: Record<string,string>) => savePlan(formData({ month, ...fields }));
  await expectRedirect(save({ mode: "goals", dailyGoal: "100", contributionPct: "25" }), "/cash/plan?month=2026-12&saved=1");
  await expectRedirect(save({ mode: "expense", categoryId: category.id, fixed: "on", recurring: "on", amount: "70,25" }), "/cash/plan?month=2026-12&saved=1");
  expect((await prisma.monthlyPlan.findFirstOrThrow({ where: { storeId } })).dailyGoal?.toString()).toBe("100");
  expect((await prisma.expenseBudget.findFirstOrThrow({ where: { storeId } })).amount.toString()).toBe("70.25");
  expect(await prisma.expense.count({ where: { storeId } })).toBe(0);
  expect(await prisma.cashMovement.count({ where: { storeId } })).toBe(0);
  expect(await prisma.journalEntry.count({ where: { storeId } })).toBe(0);
  signIn((await createFixture()).owner);
  await expectRedirect(save({ mode: "expense", categoryId: category.id, amount: "20" }), "/cash/plan?month=2026-12&error=1");
});

it("PostgreSQL supplier returns roll back on journal failure and post once under concurrency", async () => {
  const { store, supplier, product, owner, cashier } = await createFixture();
  signIn(owner);
  const storeId = store.id, productId = product.id;
  await prisma.$transaction(tx => ensureTestAccounts(tx, storeId));
  await prisma.inventory.update({ where: { productId }, data: { averageCost: "4", inventoryValue: "40" } });
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await expectRedirect(createPurchase(formData({
    supplierId: supplier.id, invoiceNumber: "SRC", paymentChannel: "CASH", paidAmount: "0",
    idempotencyKey: randomUUID(),
    items: JSON.stringify([{ productId, quantity: "10", unitCost: "6", vatRate: "20", priceIncludesVat: false }]),
  })), /purchases\?created=/);
  const item = await prisma.purchaseItem.findFirstOrThrow({ where: { productId } });
  const input = { supplierId: supplier.id, itemId: item.id, quantity: "2", reference: "RET-1" };
  await expect(returnToSupplier(cashier, input)).rejects.toThrow("RETURN_FORBIDDEN");
  await expect(returnToSupplier((await createFixture()).owner, input)).rejects.toThrow("RETURN_INVALID_INPUT");
  const toggle = (isActive: boolean) => prisma.chartOfAccount.updateMany({ where: { storeId, code: "391" }, data: { isActive } });
  await toggle(false);
  await expect(returnToSupplier(owner, input)).rejects.toThrow("JOURNAL_ACCOUNT_NOT_FOUND");
  const inventory = () => prisma.inventory.findUniqueOrThrow({ where: { productId } });
  const balance = async () => (await prisma.supplier.findUniqueOrThrow({ where: { id: supplier.id } })).balance.toFixed(2);
  expect((await inventory()).quantity.toString()).toBe("20");
  expect(await balance()).toBe("72.00");
  expect(await prisma.stockMovement.count({ where: { storeId, type: "PURCHASE_RETURN" } })).toBe(0);
  await toggle(true);
  const [id, retry] = await Promise.all([returnToSupplier(owner, input), returnToSupplier(owner, input)]);
  expect(id).toBe(retry);
  expect(await balance()).toBe("57.60");
  expect((await inventory()).inventoryValue?.toString()).toBe("90");
  expect((await inventory()).quantity.toString()).toBe("18");
  const journal = await prisma.journalEntry.findFirstOrThrow({ where: { storeId, sourceId: id },
    include: { lines: { include: { account: true } } } });
  expect(Object.fromEntries(journal.lines.map(l => [l.account.code, l.debit.minus(l.credit).toFixed(2)])))
    .toEqual({ "320": "14.40", "153": "-10.00", "391": "-2.40", "621": "-2.00" });
  await expect(returnToSupplier(owner, { ...input, quantity: "3" })).rejects.toThrow("RETURN_DUPLICATE");
  await expect(returnToSupplier(owner, { ...input, reference: "RET-2", quantity: "9" })).rejects.toThrow("RETURN_INVALID_QUANTITY");
  await returnToSupplier(owner, { ...input, reference: "RET-2", quantity: "8" });
  expect(await balance()).toBe("0.00");
  expect(await prisma.cashMovement.count({ where: { storeId } })).toBe(0);
});

it("PostgreSQL actual supplier return preserves a prior negative balance and creates only new return credit", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  const actor = { storeId, userId: data.owner.id };
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.inventory.update({ where: { productId: data.product.id }, data: { quantity: "10", averageCost: "4", inventoryValue: "40" } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, storeId);
    await createTestOpeningJournal(tx, {
      ...actor, description: "Opening stock for actual supplier return", sourceType: "OPENING_BALANCE",
      idempotencyKey: `ACTUAL-SUPPLIER-RETURN-OPENING-STOCK:${data.product.id}`,
      lines: [{ accountCode: "153", debit: "40.00" }, { accountCode: "500", credit: "40.00" }],
    });
  });

  signIn(data.owner);
  await expectRedirect(createPurchase(formData({
    supplierId: data.supplier.id, invoiceNumber: "ACTUAL-NEGATIVE-RETURN", paymentChannel: "BANK_TRANSFER", paidAmount: "72",
    idempotencyKey: randomUUID(),
    items: JSON.stringify([{ productId: data.product.id, quantity: "10", unitCost: "6", vatRate: "20", priceIncludesVat: false }]),
  })), /purchases\?created=/);

  const purchase = await prisma.purchase.findFirstOrThrow({ where: { storeId, supplierId: data.supplier.id } });
  const item = await prisma.purchaseItem.findFirstOrThrow({ where: { purchaseId: purchase.id } });
  const afterPurchase = await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } });
  const afterPurchaseInventory = await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } });
  expect(afterPurchase.balance.toFixed(2)).toBe("0.00");
  expect(afterPurchaseInventory.quantity.toFixed(3)).toBe("20.000");
  expect(afterPurchaseInventory.inventoryValue?.toFixed(2)).toBe("100.00");

  // Introduce a consistent synthetic historical negative only immediately before the real return.
  await prisma.$transaction(async tx => {
    await tx.supplier.update({ where: { id: data.supplier.id }, data: { balance: "-5.00" } });
    await tx.supplierLedgerEntry.create({ data: {
      storeId, supplierId: data.supplier.id, type: "OPENING", amount: "-5.00", balanceAfter: "-5.00",
      note: "Synthetic historical negative supplier balance before return",
    } });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Synthetic historical negative supplier balance", sourceType: "OPENING_BALANCE",
      idempotencyKey: `ACTUAL-NEGATIVE-SUPPLIER-OPENING:${data.supplier.id}`,
      lines: [{ accountCode: "320", debit: "5.00" }, { accountCode: "500", credit: "5.00" }],
    });
  });
  const beforeReturn = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } })).balance.toFixed(2)).toBe("-5.00");
  expect((await prisma.supplierLedgerEntry.aggregate({
    where: { storeId, supplierId: data.supplier.id }, _sum: { amount: true },
  }))._sum.amount?.toFixed(2)).toBe("-5.00");
  expect(beforeReturn.suppliers.actual.toFixed(2)).toBe("-5.00");
  expect(beforeReturn.suppliers.accounting.toFixed(2)).toBe("-5.00");
  expect(beforeReturn.suppliers.difference.toFixed(2)).toBe("0.00");
  expect(beforeReturn.stock.difference.toFixed(2)).toBe("0.00");
  expect(beforeReturn.journalDifference.toFixed(2)).toBe("0.00");
  expect(beforeReturn.invalidJournalCount).toBe(0);

  const input = { supplierId: data.supplier.id, itemId: item.id, quantity: "2", reference: "ACTUAL-NEGATIVE-RETURN" };
  const returnId = await returnToSupplier(data.owner, input);
  const supplier = await prisma.supplier.findUniqueOrThrow({ where: { id: data.supplier.id } });
  const inventory = await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } });
  const position = await prisma.partyPosition.findFirstOrThrow({
    where: { storeId, supplierId: data.supplier.id, kind: "RETURN", origin: "RETURN_DOCUMENT" },
  });
  expect(supplier.balance.toFixed(2)).toBe("-5.00");
  expect(inventory.quantity.toFixed(3)).toBe("18.000");
  expect(inventory.inventoryValue?.toFixed(2)).toBe("90.00");
  expect(position.amount.toFixed(2)).toBe("14.40");

  const returnJournal = await prisma.journalEntry.findFirstOrThrow({
    where: { storeId, sourceType: "PURCHASE_RETURN", sourceId: returnId },
    include: { lines: { include: { account: true } } },
  });
  expect(Object.fromEntries(returnJournal.lines.map(line => [line.account.code, line.debit.minus(line.credit).toFixed(2)])))
    .toEqual({ "320": "14.40", "153": "-10.00", "391": "-2.40", "621": "-2.00" });

  const classificationJournal = await prisma.journalEntry.findFirstOrThrow({
    where: { storeId, sourceType: "MANUAL", reference: returnId },
    include: { lines: { include: { account: true } } },
  });
  expect(Object.fromEntries(classificationJournal.lines.map(line => [line.account.code, line.debit.minus(line.credit).toFixed(2)])))
    .toEqual({ "127": "14.40", "320": "-14.40" });
  expect((await prisma.supplierLedgerEntry.aggregate({
    where: { storeId, supplierId: data.supplier.id }, _sum: { amount: true },
  }))._sum.amount?.toFixed(2)).toBe("-5.00");

  const result = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(result.suppliers.actual.toFixed(2)).toBe("-5.00");
  expect(result.suppliers.accounting.toFixed(2)).toBe("-5.00");
  expect(result.suppliers.difference.toFixed(2)).toBe("0.00");
  expect(result.stock.actual.toFixed(2)).toBe("90.00");
  expect(result.stock.difference.toFixed(2)).toBe("0.00");
  expect(result.positionControls.find(row => row.code === "127")).toMatchObject({
    actual: new Prisma.Decimal("14.40"), difference: new Prisma.Decimal("0.00"),
  });
  expect(result.positionControls.find(row => row.code === "159")).toMatchObject({
    actual: new Prisma.Decimal("0.00"), difference: new Prisma.Decimal("0.00"),
  });
  expect(result.journalDifference.toFixed(2)).toBe("0.00");
  expect(result.invalidJournalCount).toBe(0);
  expect(result.bank.toFixed(2)).toBe("-72.00");

  const positionCount = await prisma.partyPosition.count({ where: { storeId } });
  const movementCount = await prisma.stockMovement.count({ where: { storeId, type: "PURCHASE_RETURN" } });
  const journalCount = await prisma.journalEntry.count({ where: { storeId, sourceType: "PURCHASE_RETURN" } });
  expect(await returnToSupplier(data.owner, input)).toBe(returnId);
  expect(await prisma.partyPosition.count({ where: { storeId } })).toBe(positionCount);
  expect(await prisma.stockMovement.count({ where: { storeId, type: "PURCHASE_RETURN" } })).toBe(movementCount);
  expect(await prisma.journalEntry.count({ where: { storeId, sourceType: "PURCHASE_RETURN" } })).toBe(journalCount);
});

it("PostgreSQL actual customer return preserves a prior negative balance and creates only new return credit", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  const actor = { storeId, userId: data.owner.id };
  await prisma.store.update({ where: { id: storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.inventory.update({ where: { productId: data.product.id }, data: { quantity: "10", averageCost: "7", inventoryValue: "70" } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, storeId);
    await createTestOpeningJournal(tx, {
      ...actor, description: "Opening stock for actual customer return", sourceType: "OPENING_BALANCE",
      idempotencyKey: `ACTUAL-CUSTOMER-RETURN-OPENING-STOCK:${data.product.id}`,
      lines: [{ accountCode: "153", debit: "70.00" }, { accountCode: "500", credit: "70.00" }],
    });
  });

  await openTill(data.owner, "0.00");
  signIn(data.owner);
  const sale = await completeSale(randomUUID(), [{ productId: data.product.id, quantity: 1 }], "CREDIT", data.customer.id);
  expect(sale).toMatchObject({ success: true, total: "12.50" });
  if (!sale.success) throw new Error(sale.error);
  const item = await prisma.saleItem.findFirstOrThrow({ where: { saleId: sale.saleId } });
  expect(item.costAmount?.toFixed(2)).toBe("7.00");
  await expectRedirect(recordCustomerPayment(formData({
    customerId: data.customer.id, documentId: sale.saleId, amount: "12.50", method: "CASH", idempotencyKey: randomUUID(),
  })), `/customers/${data.customer.id}?payment=1`);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } })).balance.toFixed(2)).toBe("0.00");

  // Introduce a consistent synthetic historical negative only immediately before the real return.
  await prisma.$transaction(async tx => {
    await tx.customer.update({ where: { id: data.customer.id }, data: { balance: "-5.00" } });
    await tx.customerLedgerEntry.create({ data: {
      storeId, customerId: data.customer.id, type: "OPENING", amount: "-5.00", balanceAfter: "-5.00",
      note: "Synthetic historical negative customer balance before return",
    } });
    await createTestOpeningJournal(tx, {
      ...actor, description: "Synthetic historical negative customer balance", sourceType: "OPENING_BALANCE",
      idempotencyKey: `ACTUAL-NEGATIVE-CUSTOMER-OPENING:${data.customer.id}`,
      lines: [{ accountCode: "500", debit: "5.00" }, { accountCode: "120", credit: "5.00" }],
    });
  });
  const beforeReturn = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } })).balance.toFixed(2)).toBe("-5.00");
  expect((await prisma.customerLedgerEntry.aggregate({
    where: { storeId, customerId: data.customer.id }, _sum: { amount: true },
  }))._sum.amount?.toFixed(2)).toBe("-5.00");
  expect(beforeReturn.customers.actual.toFixed(2)).toBe("-5.00");
  expect(beforeReturn.customers.accounting.toFixed(2)).toBe("-5.00");
  expect(beforeReturn.customers.difference.toFixed(2)).toBe("0.00");
  expect(beforeReturn.stock.difference.toFixed(2)).toBe("0.00");
  expect(beforeReturn.journalDifference.toFixed(2)).toBe("0.00");
  expect(beforeReturn.invalidJournalCount).toBe(0);

  const request = { saleId: sale.saleId, returnVersion: "0", saleItemId: item.id, [`quantity_${item.id}`]: "1" };
  await expectRedirect(returnSale(formData(request)), /NEXT_REDIRECT:\/sales\/history\?reversed=/);
  const customer = await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } });
  const inventory = await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } });
  const position = await prisma.partyPosition.findFirstOrThrow({
    where: { storeId, customerId: data.customer.id, kind: "RETURN", origin: "RETURN_DOCUMENT" },
  });
  expect(position.kind).toBe("RETURN");
  expect(customer.balance.toFixed(2)).toBe("-5.00");
  expect(inventory.quantity.toFixed(3)).toBe("10.000");
  expect(inventory.inventoryValue?.toFixed(2)).toBe("70.00");
  expect(position.amount.toFixed(2)).toBe("12.50");

  const saleReturn = await prisma.saleReturn.findFirstOrThrow({ where: { saleId: sale.saleId } });
  const returnJournal = await prisma.journalEntry.findFirstOrThrow({
    where: { storeId, sourceType: "SALE_RETURN", sourceId: saleReturn.id },
    include: { lines: { include: { account: true } } },
  });
  expect(Object.fromEntries(returnJournal.lines.map(line => [line.account.code, line.debit.minus(line.credit).toFixed(2)])))
    .toEqual({ "610": "10.42", "391": "2.08", "120": "-12.50", "153": "7.00", "621": "-7.00" });

  const classificationJournal = await prisma.journalEntry.findFirstOrThrow({
    where: { storeId, sourceType: "MANUAL", reference: saleReturn.id },
    include: { lines: { include: { account: true } } },
  });
  expect(Object.fromEntries(classificationJournal.lines.map(line => [line.account.code, line.debit.minus(line.credit).toFixed(2)])))
    .toEqual({ "120": "12.50", "329": "-12.50" });
  expect((await prisma.customerLedgerEntry.aggregate({
    where: { storeId, customerId: data.customer.id }, _sum: { amount: true },
  }))._sum.amount?.toFixed(2)).toBe("-5.00");

  const customerPayments = await prisma.cashMovement.findMany({ where: { storeId, type: "CUSTOMER_PAYMENT" } });
  expect(customerPayments).toHaveLength(1);
  expect(customerPayments[0].amount.toFixed(2)).toBe("12.50");
  const result = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(result.customers.actual.toFixed(2)).toBe("-5.00");
  expect(result.customers.accounting.toFixed(2)).toBe("-5.00");
  expect(result.customers.difference.toFixed(2)).toBe("0.00");
  expect(result.stock.actual.toFixed(2)).toBe("70.00");
  expect(result.stock.difference.toFixed(2)).toBe("0.00");
  expect(result.positionControls.find(row => row.code === "329")).toMatchObject({
    actual: new Prisma.Decimal("12.50"), difference: new Prisma.Decimal("0.00"),
  });
  expect(result.positionControls.find(row => row.code === "340")).toMatchObject({
    actual: new Prisma.Decimal("0.00"), difference: new Prisma.Decimal("0.00"),
  });
  expect(result.journalDifference.toFixed(2)).toBe("0.00");
  expect(result.invalidJournalCount).toBe(0);
  expect(result.cash.toFixed(2)).toBe("12.50");

  const positionCount = await prisma.partyPosition.count({ where: { storeId } });
  const returnCount = await prisma.saleReturn.count({ where: { storeId, saleId: sale.saleId } });
  const movementCount = await prisma.stockMovement.count({ where: { storeId, type: "RETURN" } });
  const journalCount = await prisma.journalEntry.count({ where: { storeId, sourceType: "SALE_RETURN" } });
  await expectRedirect(returnSale(formData(request)), "/sales/history?error=sale");
  expect(await prisma.partyPosition.count({ where: { storeId } })).toBe(positionCount);
  expect(await prisma.saleReturn.count({ where: { storeId, saleId: sale.saleId } })).toBe(returnCount);
  expect(await prisma.stockMovement.count({ where: { storeId, type: "RETURN" } })).toBe(movementCount);
  expect(await prisma.journalEntry.count({ where: { storeId, sourceType: "SALE_RETURN" } })).toBe(journalCount);
});


describe("PostgreSQL assistant proof security", () => {
  async function setup() {
    const data = await createFixture();
    signIn(data.owner);

    const actor = {
      storeId: data.store.id,
      userId: data.owner.id,
    };

    const { createDraftProofToken } = await import("@/lib/smart-assistant/draft-proof-core");

    const issue = (now = Date.now()) => {
      const token = createDraftProofToken(
        process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
        actor,
        data.supplier.id,
        JSON.stringify([{ productId: data.product.id, quantity: "5" }]),
        now,
      );
      expect(token).not.toBeNull();
      return token!;
    };

    const submit = (reference: string, token?: string) =>
      createProcurementDraft(formData({
        supplierId: data.supplier.id,
        reference,
        productId: data.product.id,
        quantity: "5",
        ...(token === undefined ? {} : { assistantProof: token }),
      }));

    const where = { storeId: data.store.id };

    const counts = async () => ({
      orders: await prisma.procurementOrder.count({ where }),
      proofs: await prisma.assistantDraftConsumption.count({ where }),
      audits: await prisma.auditEvent.count({
        where: {
          ...where,
          action: { in: [
            "PROCUREMENT_DRAFT_CREATED",
            "SMART_ASSISTANT_DRAFT_CREATED",
          ] },
        },
      }),
    });

    return { ...data, issue, submit, counts };
  }

  it("accepts a valid proof and rejects sequential replay", async () => {
    const f = await setup();
    const token = f.issue();

    await expectRedirect(f.submit("Signed-1", token), "/purchases/orders?saved=1");
    await expectRedirect(f.submit("Signed-2", token), "/purchases/orders?error=proof-or-duplicate");

    expect(await f.counts()).toEqual({ orders: 1, proofs: 1, audits: 2 });

    const record = await prisma.assistantDraftConsumption.findFirstOrThrow({
      where: { storeId: f.store.id },
    });
    const order = await prisma.procurementOrder.findUniqueOrThrow({
      where: { id: record.orderId },
    });
    expect(order.reference).toBe("Signed-1");
    expect(record.userId).toBe(f.owner.id);
  });

  it("allows exactly one concurrent submission and rolls back the loser", async () => {
    const f = await setup();
    const token = f.issue();

    const results = await Promise.allSettled([
      f.submit("Concurrent-A", token),
      f.submit("Concurrent-B", token),
    ]);

    const messages = results.map(result =>
      result.status === "rejected" ? String(result.reason) : "unexpected success",
    );

    expect(messages.filter(message => message.includes("NEXT_REDIRECT:/purchases/orders?saved=1"))).toHaveLength(1);
    expect(messages.filter(message => message.includes("NEXT_REDIRECT:/purchases/orders?error=proof-or-duplicate"))).toHaveLength(1);
    expect(await f.counts()).toEqual({ orders: 1, proofs: 1, audits: 2 });
  });

  it("rejects invalid empty and expired proofs", async () => {
    const f = await setup();

    for (const token of ["invalid", "", f.issue(Date.now() - 31 * 60_000)]) {
      await expectRedirect(f.submit(randomUUID(), token), "/purchases/orders?error=proof");
    }

    expect(await f.counts()).toEqual({ orders: 0, proofs: 0, audits: 0 });
  });

  it("rejects another user and another store", async () => {
    const f = await setup();
    const token = f.issue();
    const foreign = await createFixture();

    signIn(f.manager);
    await expectRedirect(f.submit("Wrong-user", token), "/purchases/orders?error=proof");

    signIn(foreign.owner);
    await expectRedirect(f.submit("Wrong-store", token), "/purchases/orders?error=proof");

    expect(await f.counts()).toEqual({ orders: 0, proofs: 0, audits: 0 });
    expect(await prisma.procurementOrder.count({
      where: { storeId: foreign.store.id },
    })).toBe(0);
  });

  it("does not consume a proof when the order reference conflicts", async () => {
    const f = await setup();
    const token = f.issue();

    await expectRedirect(f.submit("Existing"), "/purchases/orders?saved=1");
    await expectRedirect(f.submit("Existing", token), "/purchases/orders?error=proof-or-duplicate");

    expect(await f.counts()).toEqual({ orders: 1, proofs: 0, audits: 1 });

    await expectRedirect(f.submit("New-reference", token), "/purchases/orders?saved=1");
    expect(await f.counts()).toEqual({ orders: 2, proofs: 1, audits: 3 });
  });

  it("does not permit replay after order cancellation", async () => {
    const f = await setup();
    const token = f.issue();

    await expectRedirect(f.submit("Cancel-test", token), "/purchases/orders?saved=1");

    const order = await prisma.procurementOrder.findFirstOrThrow({
      where: { storeId: f.store.id },
    });

    await expectRedirect(changeProcurementStatus(formData({
      orderId: order.id,
      command: "cancel",
    })), "/purchases/orders?saved=1");

    await expectRedirect(f.submit("Replay-cancelled", token), "/purchases/orders?error=proof-or-duplicate");

    expect(await f.counts()).toEqual({ orders: 1, proofs: 1, audits: 2 });
    expect((await prisma.procurementOrder.findUniqueOrThrow({
      where: { id: order.id },
    })).status).toBe("CANCELLED");
  });

  it("rejects a foreign product without consuming a valid proof", async () => {
    const f = await setup();
    const foreign = await createFixture();
    const token = f.issue();
    signIn(f.owner);
    await expectRedirect(createProcurementDraft(formData({
      supplierId: f.supplier.id, reference: "Foreign-product", productId: foreign.product.id,
      quantity: "5", assistantProof: token,
    })), "/purchases/orders?error=validation");
    expect(await f.counts()).toEqual({ orders: 0, proofs: 0, audits: 0 });
    await expectRedirect(f.submit("Valid-retry", token), "/purchases/orders?saved=1");
    expect(await f.counts()).toEqual({ orders: 1, proofs: 1, audits: 2 });
    expect(await prisma.procurementOrder.count({ where: { storeId: foreign.store.id } })).toBe(0);
  });

  it("denies cashier procurement and preserves the owner's unused proof", async () => {
    const f = await setup();
    const token = f.issue();
    signIn(f.cashier);
    await expectRedirect(f.submit("Cashier-signed", token), "/");
    await expectRedirect(f.submit("Cashier-manual"), "/");
    expect(await f.counts()).toEqual({ orders: 0, proofs: 0, audits: 0 });
    signIn(f.owner);
    await expectRedirect(f.submit("Owner-retry", token), "/purchases/orders?saved=1");
    expect(await f.counts()).toEqual({ orders: 1, proofs: 1, audits: 2 });
  });

  it("preserves ordinary manual procurement", async () => {
    const f = await setup();

    await expectRedirect(f.submit("Manual-A"), "/purchases/orders?saved=1");
    await expectRedirect(f.submit("Manual-B"), "/purchases/orders?saved=1");
    await expectRedirect(f.submit("Manual-A"), "/purchases/orders?error=duplicate");

    expect(await f.counts()).toEqual({ orders: 2, proofs: 0, audits: 2 });
  });
});

it("PostgreSQL procurement separates approval from stock and receives only the remaining quantity once", async () => {
  const { owner, product, store, supplier } = await createFixture();
  signIn(owner);
  await expectRedirect(createProcurementDraft(formData({
    supplierId: supplier.id, reference: "Order test", productId: product.id, quantity: "5",
  })), "/purchases/orders?saved=1");
  const order = await prisma.procurementOrder.findFirstOrThrow({ where: { storeId: store.id } });
  const change = (command: string) => changeProcurementStatus(formData({ orderId: order.id, command }));
  const receipt = (quantity: string, key: string, invoiceNumber = key) => createPurchase(formData({
    supplierId: supplier.id, orderId: order.id, invoiceNumber, idempotencyKey: key,
    paymentChannel: "CASH", paidAmount: "0",
    items: JSON.stringify([{ productId: product.id, quantity, unitCost: "7", vatRate: "20", priceIncludesVat: false, discountAmount: "0" }]),
  }));
  const firstKey = randomUUID();
  await expectRedirect(receipt("2", firstKey), /error=order&order=/);
  signIn((await createFixture()).owner);
  await expectRedirect(change("approve"), "/purchases/orders?error=state");
  signIn(owner);
  await expectRedirect(change("approve"), "/purchases/orders?saved=1");
  expect(await prisma.purchase.count({ where: { storeId: store.id } })).toBe(0);
  expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: product.id } })).quantity.toString()).toBe("10");
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: supplier.id } })).balance.toString()).toBe("0");
  await Promise.all([
    expectRedirect(receipt("2", firstKey), /purchases\?created=/),
    expectRedirect(receipt("2", firstKey), /purchases\?created=/),
  ]);
  await expectRedirect(receipt("2", randomUUID(), firstKey), /error=orderInvoice&order=/);
  await expectRedirect(receipt("2", firstKey), /purchases\?created=/);
  expect((await prisma.procurementOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PARTIAL");
  expect((await getInventoryInsights(prisma, store.id, { page: 1 })).rows[0].pendingQuantity).toBe("3");
  await expectRedirect(receipt("4", randomUUID()), /error=orderQuantity&order=/);
  await expectRedirect(receipt("3", randomUUID()), /purchases\?created=/);
  expect(await prisma.procurementReceipt.count({ where: { orderId: order.id } })).toBe(2);
  expect((await prisma.procurementOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("RECEIVED");
  expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: product.id } })).quantity.toString()).toBe("15");
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: supplier.id } })).balance.toString()).toBe("42");
  await expectRedirect(change("cancel"), "/purchases/orders?error=state");
});

it("PostgreSQL reconciliation finds imbalanced posted journals even when their deltas cancel", async () => {
  const { store } = await createFixture();
  await prisma.$transaction(tx => ensureTestAccounts(tx, store.id));
  const account = await prisma.chartOfAccount.findFirstOrThrow({ where: { storeId: store.id, code: "100" } });
  for (const [index, amounts] of [{ debit: "5", credit: "0" }, { debit: "0", credit: "5" }].entries()) {
    await prisma.journalEntry.create({ data: {
      storeId: store.id, entryNumber: index + 1, description: "Isolated malformed journal", status: "POSTED",
      postedAt: new Date(), lines: { create: { accountId: account.id, ...amounts } },
    } });
  }
  const result = await prisma.$transaction(tx => getAccountingReconciliation(tx, store.id));
  expect(result.journalDifference.toFixed(2)).toBe("0.00");
  expect(result.invalidJournalCount).toBe(2);
});

it("PostgreSQL trial balance separates devir and period movement at the Istanbul boundary", async () => {
  const { store, owner } = await createFixture();
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, store.id);
    for (const [index, time, amount] of [
      [1, "2026-12-17T20:59:59Z", "10"], [2, "2026-12-17T21:00:00Z", "5"], [3, "2026-12-18T21:00:00Z", "20"],
    ]) await createTestOpeningJournal(tx, {
      storeId: store.id, userId: owner.id, description: "Isolated trial balance",
      sourceType: "OPENING_BALANCE", sourceId: String(index), idempotencyKey: `TRIAL_TEST:${index}`,
      entryDate: new Date(time),
      lines: [{ accountCode: "100", debit: new Prisma.Decimal(amount) }, { accountCode: "500", credit: new Prisma.Decimal(amount) }],
    });
  });
  const request = new Request("http://localhost/trial-balance?from=2026-12-18&to=2026-12-18");
  signIn(owner);
  const response = await exportTrialBalance(request);
  const summary = await (await exportTrialBalance(new Request(request.url + "&report=summary"))).text();
  expect(summary).toContain("Varlıklar;15,00");
  expect(summary).toContain("Özkaynak hesapları;15,00");
  expect(summary).toContain("Bilanço farkı;0,00");
  const ledger = await (await exportBook(new Request(request.url + "&book=ledger"))).text();
  expect(ledger.split("\r\n")).toHaveLength(3);
  expect(ledger).toContain(";5,00;0,00;15,00");
  expect(ledger).toContain(";0,00;5,00;-15,00");
  expect(await (await exportBook(request)).text()).not.toContain("15,00");
  expect(response.status).toBe(200);
  expect(await response.text()).toMatch(/"100";"[^"]+";10,00;5,00;0,00;15,00/);
  signIn((await createFixture()).owner);
  expect(await (await exportTrialBalance(request)).text()).not.toContain("15,00");
  expect(await (await exportBook(request)).text()).not.toContain("OPENING_BALANCE");
});

it.skipIf(!process.env.RESET_DATABASE_URL)("PostgreSQL verifies physical reset target before any destructive action", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  const target = new URL(process.env.RESET_DATABASE_URL!);
  const testDatabase = new URL(process.env.DATABASE_URL!);
  expect(target.hostname).toBe("127.0.0.1");
  expect(target.host).toBe(testDatabase.host);
  expect(target.pathname).toBe(testDatabase.pathname);
  const snapshot = () => prisma.product.findMany({ where: { storeId }, orderBy: { id: "asc" } });
  const before = await snapshot();
  expect(before.length).toBeGreaterThan(0);
  const reset = (flags: string[], environment = process.env) => promisify(execFile)(process.execPath,
    ["--import", "tsx", "scripts/production-data-reset.ts", `--store=${storeId}`, ...flags], { env: environment });
  const { stdout } = await reset(["--dry-run"]);
  const plan = JSON.parse(stdout);
  expect(plan.counts.Product).toBe(before.length);
  const applyFlags = ["--apply", `--confirm=${plan.confirm}`];
  await expect(reset(applyFlags, { ...process.env, AKILLI_BAKKAL_RESET_TEST_DATA_DIRECTORY: "",
    AKILLI_BAKKAL_ALLOW_PRODUCTION_RESET: "YES" })).rejects.toThrow("FULL_WIPE_PRODUCTION_FORBIDDEN");
  await expect(reset(applyFlags, { ...process.env, RESET_DATABASE_URL: `${target.href}&host=192.0.2.1` }))
    .rejects.toThrow("FULL_WIPE_PRODUCTION_FORBIDDEN");
  const wrongRoot = await mkdtemp(join(tmpdir(), "ak-procurement-"));
  try {
    const wrongDirectory = join(wrongRoot, "cluster");
    await mkdir(wrongDirectory);
    await expect(reset(applyFlags, { ...process.env, AKILLI_BAKKAL_RESET_TEST_DATA_DIRECTORY: wrongDirectory }))
      .rejects.toThrow("FULL_WIPE_PRODUCTION_FORBIDDEN");
  } finally { await rm(wrongRoot, { recursive: true, force: true }); }
  // Correct physical instance reaches the confirmation gate, but never invokes backup or DELETE.
  await expect(reset(["--apply", "--confirm=incorrect"])).rejects.toThrow("Confirmation mismatch");
  expect(await snapshot()).toEqual(before);
});

it("PostgreSQL reconciles a fresh store through purchase, sales, return, payments and expense", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  const other = await createFixture();
  await prisma.$transaction(async tx => {
    await tx.inventory.update({ where: { productId: data.product.id },
      data: { quantity: 0, averageCost: 0, inventoryValue: 0 } });
    await tx.store.update({ where: { id: storeId },
      data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
    await ensureTestAccounts(tx, storeId);
  });
  await openTill(data.owner, "0.00");
  signIn(data.owner);
  await expectRedirect(recordCashAdjustment(formData({
    amount: "100", operation: "OWNER_LOAN", note: "Fresh store cash funding", idempotencyKey: randomUUID(),
  })), "/cash?movement=created");
  await expectRedirect(createPurchase(formData({
    supplierId: data.supplier.id, invoiceNumber: "FRESH-001", paidAmount: "0", method: "CASH",
    idempotencyKey: randomUUID(),
    items: JSON.stringify([{ productId: data.product.id, quantity: "10", unitCost: "6",
      vatRate: "20", priceIncludesVat: false }]),
  })), /NEXT_REDIRECT:\/purchases\?created=/);
  const cash = await completeSale(randomUUID(), [{ productId: data.product.id, quantity: 2 }],
    "CASH", undefined, "0", "25.00");
  expect(cash).toMatchObject({ success: true, total: "25.00" });
  if (!cash.success) throw new Error("Cash sale failed");
  const item = await prisma.saleItem.findFirstOrThrow({ where: { saleId: cash.saleId } });
  await expectRedirect(returnSale(formData({
    saleId: cash.saleId, saleItemId: item.id, [`quantity_${item.id}`]: "1", method: "CASH",
  })), /NEXT_REDIRECT:\/sales\/history\?reversed=/);
  expect(await completeSale(randomUUID(), [{ productId: data.product.id, quantity: 1 }],
    "CREDIT", data.customer.id, "0")).toMatchObject({ success: true, total: "12.50" });
  await expectRedirect(recordCustomerPayment(formData({
    customerId: data.customer.id, amount: "5", method: "CASH", idempotencyKey: randomUUID(),
  })), `/customers/${data.customer.id}?payment=1`);
  await expectRedirect(recordSupplierPayment(formData({
    supplierId: data.supplier.id, amount: "20", method: "CASH", idempotencyKey: randomUUID(),
  })), `/suppliers/${data.supplier.id}?payment=1`);
  await expectRedirect(createExpenseCategory(formData({ name: "Deneme gideri" })), "/cash?category=created");
  const category = await prisma.expenseCategory.findFirstOrThrow({ where: { storeId, name: "Deneme gideri" } });
  await expectRedirect(recordExpense(formData({
    categoryId: category.id, amount: "3", method: "CASH", note: "Fresh store expense", idempotencyKey: randomUUID(),
  })), "/cash?expense=created");
  const till = await prisma.cashSession.findFirstOrThrow({ where: { storeId, closedAt: null } });
  await expectRedirect(closeCashSession(formData({ sessionId: till.id, countedAmount: "94.50" })), "/cash?closed=1");
  const closed = await prisma.cashSession.findUniqueOrThrow({ where: { id: till.id } });
  expect(closed.expectedAmount?.toFixed(2)).toBe("94.50");
  expect(closed.difference?.toFixed(2)).toBe("0.00");
  const reconciliation = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(reconciliation.invalidJournalCount).toBe(0);
  expect(reconciliation.journalDifference.toFixed(2)).toBe("0.00");
  for (const [result, total] of [[reconciliation.stock, "48.00"], [reconciliation.customers, "7.50"],
    [reconciliation.suppliers, "52.00"]] as const) {
    expect(result.actual.toFixed(2)).toBe(total);
    expect(result.difference.toFixed(2)).toBe("0.00");
  }
  const accountLines = await prisma.journalLine.findMany({
    where: { journalEntry: { storeId, status: "POSTED" }, account: { code: { in: ["191", "391", "621"] } } },
    select: { debit: true, credit: true, account: { select: { code: true } } },
  });
  for (const [code, total] of [["191", "12.00"], ["391", "-4.17"], ["621", "12.00"]]) {
    const balance = accountLines.filter(line => line.account.code === code)
      .reduce((sum, line) => sum.plus(line.debit).minus(line.credit), new Prisma.Decimal(0));
    expect(balance.toFixed(2)).toBe(total);
  }
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(new Date());
  const reports = `http://localhost/accounting?from=${day}&to=${day}`;
  const trial = await exportTrialBalance(new Request(reports));
  const ledger = await exportBook(new Request(reports + "&book=ledger"));
  expect(trial.status).toBe(200);
  expect(ledger.status).toBe(200);
  expect(await trial.text()).toMatch(/"153";[^\r\n]+;48,00/);
  expect(await ledger.text()).toMatch(/;48,00(?:\r?\n|$)/);

  if (process.env.RESET_DATABASE_URL) {
    const target = new URL(process.env.RESET_DATABASE_URL);
    const testDatabase = new URL(process.env.DATABASE_URL!);
    expect(target.hostname).toBe("127.0.0.1");
    expect(target.host).toBe(testDatabase.host);
    expect(target.pathname).toBe(testDatabase.pathname);
    expect(target.pathname).toMatch(/^\/akilli_bakkal_acceptance_test_[a-f0-9]{12}$/);
    const reset = (flags: string[], environment = process.env) => promisify(execFile)(process.execPath,
      ["--import", "tsx", "scripts/production-data-reset.ts", `--store=${storeId}`, ...flags], { env: environment });
    const categoryToReset = await prisma.category.create({ data: { storeId, name: "Test-only category" } });
    await prisma.product.update({ where: { id: other.product.id }, data: { categoryId: categoryToReset.id } });
    await expect(reset(["--dry-run"])).rejects.toThrow("Out-of-scope reference: Product -> Category");
    const otherBeforeReset = await prisma.product.update({ where: { id: other.product.id }, data: { categoryId: null } });
    const device = await prisma.posDevice.create({ data: { storeId, name: "Offline fixture" } });
    const credential = await prisma.offlineCredential.create({ data: {
      storeId, deviceId: device.id, userId: data.owner.id,
      credentialId: randomUUID(), publicKey: Buffer.from("fixture-only"), signingKey: "fixture-only",
      authVersion: data.owner.authVersion, expiresAt: new Date(Date.now() + 60_000),
    } });
    const { stdout } = await reset(["--dry-run"]);
    const plan = JSON.parse(stdout);
    expect(plan.counts).toMatchObject({ Sale: 2, SaleReturn: 1, Purchase: 1, Expense: 1 });
    await expect(reset(["--apply", "--confirm=incorrect"])).rejects.toThrow("Confirmation mismatch");
    await expect(reset(["--apply", `--confirm=${plan.confirm}`], {
      ...process.env, BACKUP_ENCRYPTION_KEY: "invalid-test-key",
    })).rejects.toThrow("BACKUP_KEY_REQUIRED");
    expect(await prisma.sale.count({ where: { storeId } })).toBe(2);
    const preservedAccounts = await prisma.chartOfAccount.findMany({ where: { storeId }, orderBy: { id: "asc" } });
    const { stdout: applied } = await reset(["--apply", `--confirm=${plan.confirm}`]);
    const result = JSON.parse(applied);
    expect(result.verifiedBackup).toBeTruthy();
    expect(Object.values(result.remaining).every(value => value === 0)).toBe(true);
    expect(await prisma.chartOfAccount.findMany({ where: { storeId }, orderBy: { id: "asc" } })).toEqual(preservedAccounts);
    expect(await prisma.expenseCategory.findUnique({ where: { id: category.id } })).toEqual(category);
    expect(await prisma.store.findUnique({ where: { id: storeId } })).toMatchObject({ accountingStatus: "ACTIVE" });
    expect(await prisma.product.findUnique({ where: { id: other.product.id } })).toEqual(otherBeforeReset);
    expect(await prisma.user.findUnique({ where: { id: other.owner.id } })).toEqual(other.owner);
    const owner = await prisma.user.findUniqueOrThrow({ where: { id: data.owner.id } });
    expect(owner).toMatchObject({ role: "OWNER", authVersion: data.owner.authVersion + 1 });
    expect(await prisma.cashSession.findUnique({ where: { id: till.id } })).toBeNull();
    expect(await prisma.posDevice.findUnique({ where: { id: device.id } })).toEqual(device);
    expect(await prisma.offlineCredential.findUnique({ where: { id: credential.id } })).toBeNull();
    const zero = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
    for (const balance of [zero.stock.actual, zero.customers.actual, zero.suppliers.actual, zero.cash, zero.bank, zero.pos]) {
      expect(balance.toFixed(2)).toBe("0.00");
    }
    // Reauthentication must not allow the old cash-session identifier to be replayed.
    const newProduct = await prisma.product.create({ data: {
      storeId, name: "Recreated product", salePrice: "12.50", vatRate: "20",
    } });
    await openTill(owner, "0.00");
    const oldOperation = randomUUID();
    const request = () => new Request("http://localhost/api/offline/sales", {
      method: "POST",
      body: JSON.stringify({
        idempotencyKey: oldOperation, storeId, userId: owner.id, deviceId: device.id, cashSessionId: till.id,
        payload: {
          items: [{ productId: newProduct.id, quantity: 1 }], paymentMethod: "CASH",
          discountInput: "0", cashReceivedInput: "12.50",
          financialSnapshot: { subtotal: "12.50", discountTotal: "0", total: "12.50",
            products: [{ productId: newProduct.id, unitPrice: "12.50", vatRate: "20" }] },
        },
      }),
    });
    signIn(data.owner);
    expect((await postOfflineSale(request())).status).toBe(401);
    signIn(owner);
    const replay = await postOfflineSale(request());
    expect(replay.status).toBe(409);
    expect(await replay.json()).toMatchObject({ code: "OFFLINE_CASH_SESSION_CONFLICT" });
    expect(await prisma.sale.count({ where: { storeId } })).toBe(0);
  }
}, 120_000);

it("PostgreSQL activates an empty LEGACY store and serializes repeated activation", async () => {
  const { owner, manager, cashier, store } = await createFixture();
  const empty = await prisma.store.create({ data: { name: "Empty activation fixture" } });
  const emptyOwner = await prisma.user.create({
    data: { storeId: empty.id, name: "Empty owner", email: `${randomUUID()}@integration.invalid`,
      passwordHash: "fixture-only", role: "OWNER" },
  });
  const zero = formData({ cash: "0", bank: "0", pos: "0", confirmed: "yes" });
  for (const role of [manager, cashier]) {
    signIn(role);
    await expectRedirect(beginAccountingTransition(formData({ confirmed: "yes" })), "/");
    await expectRedirect(activateAccounting(zero), "/");
  }
  signIn(owner);
  expect(await prisma.store.findUnique({ where: { id: store.id } })).toMatchObject({ accountingStatus: "LEGACY" });
  signIn(emptyOwner);
  await expect(activateAccounting(zero)).rejects.toThrow("ACCOUNTING_NOT_PREPARING");
  await beginAccountingTransition(formData({ confirmed: "yes" }));
  await expect(activateAccounting(formData({ cash: "0", bank: "0", confirmed: "yes" }))).rejects.toThrow("INVALID_CONFIRMED_BALANCE");
  await expect(activateAccounting(formData({ cash: "1", bank: "0", pos: "0", confirmed: "yes" }))).rejects.toThrow("FINANCIAL_BALANCE_MISMATCH");
  expect(await prisma.chartOfAccount.count({ where: { storeId: empty.id } })).toBe(0);
  const concurrent = await Promise.allSettled([activateAccounting(zero), activateAccounting(zero)]);
  expect(concurrent.map(result => result.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect(await prisma.store.findUnique({ where: { id: empty.id } })).toMatchObject({
    accountingStatus: "ACTIVE", accountingActivatedAt: expect.any(Date),
  });
  expect(await prisma.chartOfAccount.count({ where: { storeId: empty.id, isActive: true } })).toBe(25);
  expect(await prisma.chartOfAccount.findFirst({ where: { storeId: empty.id, code: "611", isActive: true, isSystem: true, type: "REVENUE" } })).not.toBeNull();
  expect(await prisma.auditEvent.count({ where: { storeId: empty.id, action: "ACCOUNTING_ACTIVATED" } })).toBe(1);
});

it("PostgreSQL batch-values only zero-quantity opening inventory with role, status and idempotence controls", async () => {
  const data = await createFixture();
  const foreign = await createFixture();
  const emptyProduct = await prisma.product.create({
    data: {
      storeId: data.store.id, name: "Synthetic zero-stock opening product",
      purchasePrice: "9", salePrice: "14",
      inventory: { create: { storeId: data.store.id, quantity: "0" } },
    },
  });
  const confirmed = formData({ confirmed: "yes" });
  signIn(data.owner);
  await expect(valueEmptyOpeningStock(confirmed)).rejects.toThrow("ACCOUNTING_NOT_PREPARING");
  await prisma.store.update({ where: { id: data.store.id }, data: { accountingStatus: "PREPARING" } });
  await expect(valueEmptyOpeningStock(formData({}))).rejects.toThrow("ACCOUNTING_CONFIRMATION_REQUIRED");
  for (const actor of [data.manager, data.cashier]) {
    signIn(actor);
    await expectRedirect(valueEmptyOpeningStock(confirmed), "/");
  }
  signIn(data.owner);
  await valueEmptyOpeningStock(confirmed);
  const empty = await prisma.inventory.findUniqueOrThrow({ where: { productId: emptyProduct.id } });
  expect(empty.quantity.toFixed(3)).toBe("0.000");
  expect(empty.inventoryValue?.toFixed(2)).toBe("0.00");
  expect(empty.averageCost?.toFixed(6)).toBe("0.000000");
  const stocked = await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } });
  expect(stocked.quantity.toFixed(3)).toBe("10.000");
  expect(stocked.inventoryValue).toBeNull();
  expect(stocked.averageCost).toBeNull();
  const entries = await prisma.stockMovement.count({ where: { storeId: data.store.id, productId: emptyProduct.id } });
  expect(entries).toBe(1);
  await valueEmptyOpeningStock(confirmed);
  expect(await prisma.stockMovement.count({ where: { storeId: data.store.id, productId: emptyProduct.id } })).toBe(1);
  expect(await prisma.auditEvent.count({ where: { storeId: data.store.id, action: "ACCOUNTING_EMPTY_STOCK_BATCH_VALUED" } })).toBe(1);
  expect(await prisma.inventory.findUniqueOrThrow({ where: { productId: foreign.product.id } })).toMatchObject({ inventoryValue: null });
});

it("PostgreSQL resets a legacy store, posts verified opening balances and records its first sale", async () => {
  const data = await createFixture();
  const storeId = data.store.id;
  let owner = data.owner;
  if (process.env.RESET_DATABASE_URL) {
    const url = new URL(process.env.RESET_DATABASE_URL);
    const current = new URL(process.env.DATABASE_URL!);
    expect(url.hostname).toBe("127.0.0.1");
    expect(url.host).toBe(current.host);
    expect(url.pathname).toBe(current.pathname);
    expect(url.pathname).toMatch(/^\/akilli_bakkal_acceptance_test_[a-f0-9]{12}$/);
    const reset = (flags: string[]) => promisify(execFile)(process.execPath,
      ["--import", "tsx", "scripts/production-data-reset.ts", `--store=${storeId}`, ...flags]);
    const plan = JSON.parse((await reset(["--dry-run"])).stdout);
    await reset(["--apply", `--confirm=${plan.confirm}`]);
    expect(await prisma.product.count({ where: { storeId } })).toBe(0);
    owner = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
  }
  signIn(owner);
  await expectRedirect(createProduct(formData({
    name: "İlk gerçek ürün örneği", purchasePrice: "6", salePrice: "12.50",
    vatRate: "20", minStock: "1", quantity: "10", unit: "PIECE",
  })), /NEXT_REDIRECT:\/products\/[^/]+\?created=1/);
  const product = await prisma.product.findFirstOrThrow({ where: { storeId, name: "İlk gerçek ürün örneği" } });
  const customer = await prisma.customer.create({ data: { storeId, name: "Opening receivable" } });
  const supplier = await prisma.supplier.create({ data: { storeId, name: "Opening payable" } });
  await beginAccountingTransition(formData({ confirmed: "yes" }));
  const activate = formData({ confirmed: "yes", cash: "100", bank: "80", pos: "0" });
  await expect(activateAccounting(activate)).rejects.toThrow("ACCOUNTING_RECONCILIATION_INCOMPLETE");
  await expect(valueOpeningStock(formData({ productId: product.id, quantity: "10", unitCost: "0", note: "Opening count" })))
    .rejects.toThrow("OPENING_COST_REQUIRED");
  const inventories = await prisma.inventory.findMany({ where: { storeId } });
  for (const inventory of inventories) {
    await valueOpeningStock(formData({ productId: inventory.productId,
      quantity: inventory.quantity.toString(), unitCost: "6", note: "Verified opening stock" }));
  }
  await reconcileOpeningBalance(formData({ accountCode: "153", difference: String(60 * inventories.length),
    offsetAccountCode: "500", confirmed: "yes", note: "Verified opening worksheet" }));
  const csv = `type;id;balance\nCUSTOMER;${customer.id};20,00\nSUPPLIER;${supplier.id};25,00`;
  const reason = "Verified opening worksheet";
  const foreign = await createFixture();
  for (const actor of [data.manager, data.cashier]) {
    // Reset invalidates the old fixture sessions. Refresh them to exercise the role check.
    signIn(await prisma.user.findUniqueOrThrow({ where: { id: actor.id } }));
    await expectRedirect(submitPartyOpening({}, formData({ csv, note: reason })), "/");
  }
  signIn(owner);
  expect(await submitPartyOpening({}, formData({
    csv: `CUSTOMER;${foreign.customer.id};10,00`, note: reason,
  }))).toMatchObject({ error: "Etkin cari bu mağazada bulunamadı." });
  const opening = formData({ csv, note: reason });
  const preview = await submitPartyOpening({}, opening);
  expect(preview.rows?.map(row => row.previous)).toEqual(["0.00", "0.00"]);
  expect(preview.token).toMatch(/^[a-f0-9]{64}$/);
  opening.set("commit", preview.token!);
  const supplierControl = { storeId_code: { storeId, code: "320" } };
  await prisma.chartOfAccount.update({ where: supplierControl, data: { isActive: false } });
  expect(await submitPartyOpening({}, opening)).toHaveProperty("error");
  expect(await prisma.customerLedgerEntry.count({ where: { customerId: customer.id } })).toBe(0);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).balance.toFixed(2)).toBe("0.00");
  await prisma.chartOfAccount.update({ where: supplierControl, data: { isActive: true } });
  expect(await submitPartyOpening({}, opening)).toMatchObject({ applied: 2 });
  expect(await submitPartyOpening({}, opening)).toMatchObject({ error: "Önizleme güncel değil. Yeniden kontrol edin." });
  const correction = formData({ type: "CUSTOMER", partyId: customer.id, balance: "15", note: reason });
  const correctionPreview = await submitPartyOpening({}, correction);
  correction.set("commit", correctionPreview.token!);
  expect(await submitPartyOpening({}, correction)).toMatchObject({ applied: 1 });
  expect(await prisma.customerLedgerEntry.count({ where: { customerId: customer.id, type: "OPENING" } })).toBe(2);
  for (const [accountCode, balance] of [["100", "100"], ["102", "80"]]) {
    await reconcileFinancialBalance(formData({ accountCode, balance, expectedBalance: "0",
      offsetAccountCode: "500", confirmed: "yes", note: "Verified opening worksheet" }));
  }
  await prisma.chartOfAccount.update({ where: { storeId_code: { storeId, code: "600" } }, data: { isActive: false } });
  await expect(activateAccounting(activate)).rejects.toThrow("INVALID_ACTIVATION_ACCOUNT:600");
  expect(await prisma.store.findUnique({ where: { id: storeId } })).toMatchObject({ accountingStatus: "PREPARING" });
  await prisma.chartOfAccount.update({ where: { storeId_code: { storeId, code: "600" } }, data: { isActive: true } });
  await activateAccounting(activate);
  expect(await submitPartyOpening({}, formData({ csv, note: reason }))).toMatchObject({
    error: "Cari açılış yalnızca hazırlık durumunda yapılabilir.",
  });
  const balances = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(balances.journalDifference.toFixed(2)).toBe("0.00");
  expect(balances.cash.toFixed(2)).toBe("100.00");
  expect(balances.bank.toFixed(2)).toBe("80.00");
  expect(balances.customers.actual.toFixed(2)).toBe("15.00");
  expect(balances.suppliers.actual.toFixed(2)).toBe("25.00");
  await openTill(owner, "100.00");
  const sale = await completeSale(randomUUID(), [{ productId: product.id, quantity: 1 }],
    "CASH", undefined, "0", "12.50");
  expect(sale).toMatchObject({ success: true, total: "12.50" });
  if (!sale.success) throw new Error("First sale failed");
  const entry = await prisma.journalEntry.findFirstOrThrow({ where: { storeId, sourceType: "SALE", sourceId: sale.saleId },
    include: { lines: { include: { account: true } } } });
  expect(Object.fromEntries(entry.lines.map(line => [line.account.code, line.debit.minus(line.credit).toFixed(2)])))
    .toEqual({ "100": "12.50", "600": "-10.42", "391": "-2.08", "153": "-6.00", "621": "6.00" });
  const creditSale = await completeSale(randomUUID(), [{ productId: product.id, quantity: 1 }],
    "CREDIT", customer.id, "0");
  expect(creditSale).toMatchObject({ success: true, total: "12.50" });
  const reversal = formData({ mode: "correction", type: "CUSTOMER", partyId: customer.id, balance: "0", note: reason });
  const postingsBefore = await prisma.journalEntry.findMany({
    where: { storeId, idempotencyKey: { startsWith: "PARTY_OPENING:" } }, orderBy: { entryNumber: "asc" },
  });
  const activePreview = await submitPartyOpening({}, reversal);
  expect(activePreview.rows?.[0]).toMatchObject({ previous: "15.00", balance: "0.00" });
  reversal.set("commit", activePreview.token!);
  expect(await submitPartyOpening({}, reversal)).toMatchObject({ applied: 1 });
  expect(await submitPartyOpening({}, reversal)).toHaveProperty("error");
  expect(await prisma.customerLedgerEntry.count({ where: { customerId: customer.id, type: "OPENING" } })).toBe(3);
  const afterReversal = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(afterReversal.journalDifference.toFixed(2)).toBe("0.00");
  expect(afterReversal.customers.actual.toFixed(2)).toBe("12.50");
  expect(afterReversal.customers.difference.toFixed(2)).toBe("0.00");
  expect(await prisma.auditEvent.count({ where: { storeId, action: "PARTY_OPENING_CORRECTED" } })).toBe(1);
  expect(await prisma.journalEntry.findMany({
    where: { id: { in: postingsBefore.map(posting => posting.id) } }, orderBy: { entryNumber: "asc" },
  })).toEqual(postingsBefore);
  await expectRedirect(createPurchase(formData({
    supplierId: supplier.id, invoiceNumber: "AFTER-ACTIVATION", paymentChannel: "CASH", paidAmount: "0",
    idempotencyKey: randomUUID(),
    items: JSON.stringify([{ productId: product.id, quantity: "1", unitCost: "10", vatRate: "20", priceIncludesVat: false }]),
  })), /purchases\?created=/);
  const supplierCorrection = formData({
    mode: "correction", type: "SUPPLIER", partyId: supplier.id, balance: "20", note: reason,
  });
  const supplierPreview = await submitPartyOpening({}, supplierCorrection);
  expect(supplierPreview.rows?.[0]).toMatchObject({ previous: "25.00", balance: "20.00", nextBalance: "32.00" });
  supplierCorrection.set("commit", supplierPreview.token!);
  expect(await submitPartyOpening({}, supplierCorrection)).toMatchObject({ applied: 1 });
  const supplierReconciliation = await prisma.$transaction(tx => getAccountingReconciliation(tx, storeId));
  expect(supplierReconciliation.suppliers.actual.toFixed(2)).toBe("32.00");
  expect(supplierReconciliation.suppliers.difference.toFixed(2)).toBe("0.00");
  expect(supplierReconciliation.journalDifference.toFixed(2)).toBe("0.00");
}, 120_000);

it("PostgreSQL campaign management scopes draft, edit and activation to the authorized store", async () => {
  const { owner, product, store } = await createFixture();
  const localInput = (offset: number) => new Date(Date.now() + 10_800_000 + offset).toISOString().slice(0, 16);
  const input = {
    name: "Campaign draft", productId: product.id, kind: "PERCENT", value: "10",
    minimum: "1", start: localInput(-3_600_000), end: localInput(3_600_000),
  };
  signIn(owner);
  await expectRedirect(createCampaign(formData(input)), "/products/campaigns?saved=1");
  const draft = await prisma.campaign.findFirstOrThrow({ where: { storeId: store.id } });
  expect(draft.active).toBe(false);
  await expectRedirect(createCampaign(formData({ ...input, campaignId: draft.id, name: "New name", value: "15" })),
    "/products/campaigns?saved=1");
  const toggle = (active: boolean) => setCampaignActive(formData({ campaignId: draft.id, active: String(active) }));
  signIn((await createFixture()).owner);
  await expectRedirect(toggle(true), "/products/campaigns?error=scope");
  signIn(owner);
  await expectRedirect(toggle(true), "/products/campaigns?saved=1");
  expect(await prisma.campaign.findUniqueOrThrow({ where: { id: draft.id } })).toMatchObject({
    name: "New name", value: new Prisma.Decimal("15"), active: true,
  });
  await expectRedirect(toggle(false), "/products/campaigns?saved=1");
  expect((await prisma.campaign.findUniqueOrThrow({ where: { id: draft.id } })).active).toBe(false);
});

it("PostgreSQL supplier statement exports Istanbul-day balances only to the supplier's store", async () => {
  const { owner, supplier, store } = await createFixture();
  await prisma.supplier.update({ where: { id: supplier.id }, data: { balance: "85.00" } });
  const scope = { storeId: store.id, supplierId: supplier.id };
  await prisma.supplierLedgerEntry.createMany({ data: [
    { ...scope, type: "PURCHASE", amount: "100", balanceAfter: "100", createdAt: new Date("2026-12-17T20:59:59Z") },
    { ...scope, type: "PAYMENT", amount: "-30", balanceAfter: "70", createdAt: new Date("2026-12-17T21:00:00Z"), note: "=1+1" },
    { ...scope, type: "PURCHASE", amount: "15", balanceAfter: "85", createdAt: new Date("2026-12-18T21:00:00Z") },
  ] });
  const request = new Request("http://localhost/statement?from=2026-12-18&to=2026-12-18");
  const context = { params: Promise.resolve({ id: supplier.id }) };
  signIn(owner);
  const response = await exportSupplierStatement(request, context);
  expect(response.status).toBe(200);
  const csv = await response.text();
  expect(csv).toContain(";Açılış;;100,00;");
  expect(csv).toContain("Ödeme;-30,00;70,00;\"'=1+1\"");
  expect(csv).toContain(";Kapanış;;70,00;");
  signIn((await createFixture()).owner);
  expect((await exportSupplierStatement(request, context)).status).toBe(404);
});

it("PostgreSQL checkout applies a store-scoped campaign once and rejects changed offline terms", async () => {
  const { owner, product, store } = await createFixture();
  const till = await openTill(owner);
  await prisma.store.update({ where: { id: store.id }, data: { accountingStatus: "PREPARING" } });
  await prisma.$transaction(async tx => {
    const opening = await initializeStockValuation(tx, {
      storeId: store.id, userId: owner.id, productId: product.id,
      expectedQuantity: new Prisma.Decimal(10), unitCost: new Prisma.Decimal(7), note: "Campaign test opening",
    });
    await ensureTestAccounts(tx, store.id);
    await createTestOpeningJournal(tx, {
      storeId: store.id, userId: owner.id, description: "Test opening balance",
      sourceType: "OPENING_BALANCE", sourceId: opening.movementId, idempotencyKey: `TEST_OPENING:${product.id}`,
      lines: [{ accountCode: "153", debit: opening.inventoryValue }, { accountCode: "500", credit: opening.inventoryValue }],
    });
    await tx.store.update({ where: { id: store.id }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  });
  const campaign = await prisma.campaign.create({ data: {
    storeId: store.id, productId: product.id, name: "Synthetic sale offer", active: true,
    minimumQuantity: "1", value: "10", kind: "PERCENT",
    startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 120_000),
  } });
  const quoteResponse = await requestCampaignOffer(new Request("http://localhost/api/sales/campaign-offer", {
    method: "POST", body: JSON.stringify({ items: [{ productId: product.id, quantity: "1" }], discount: "0" }),
  }));
  expect(quoteResponse.status).toBe(200);
  const quote = await quoteResponse.json();
  const key = randomUUID();
  const items = [{ productId: product.id, quantity: 1 }];
  const snapshot = { products: [{ productId: product.id, unitPrice: "12.50", vatRate: "20" }],
    subtotal: "12.50", discountTotal: "1.25", total: "11.25" };
  const sell = () => completeSale(key, items, "CASH", undefined, "0", "12", undefined,
    undefined, snapshot, undefined, undefined, quote.token);
  const result = await sell();
  expect(result).toMatchObject({ success: true, total: "11.25", discountTotal: "1.25", changeDue: "0.75" });
  const sync = (idempotencyKey: string) => postOfflineSale(new Request("http://localhost/api/offline/sales", {
    method: "POST", body: JSON.stringify({ idempotencyKey, cashSessionId: till.id,
      storeId: store.id, userId: owner.id, deviceId: randomUUID(),
      payload: { items, paymentMethod: "CASH", discountInput: "0", cashReceivedInput: "12",
        financialSnapshot: { ...snapshot, campaign: { token: quote.token, expiresAt: quote.expiresAt,
          discounts: [{ productId: product.id, discount: "1.25" }] } } } }),
  }));
  const offlineKey = randomUUID();
  const synced = await sync(offlineKey);
  expect(synced.status).toBe(200);
  const syncedSale = await synced.json();
  expect(syncedSale).toMatchObject({ success: true, total: "11.25" });
  await prisma.campaign.update({ where: { id: campaign.id }, data: { active: false } });
  expect(await sell()).toEqual(result);
  expect(await (await sync(offlineKey)).json()).toEqual(syncedSale);
  const offline = await sync(randomUUID());
  expect(offline.status).toBe(409);
  expect(await offline.json()).toMatchObject({ code: "CAMPAIGN_OFFER_CHANGED" });
  expect(await prisma.sale.count({ where: { storeId: store.id } })).toBe(2);
  if (!result.success) throw new Error(result.error);
  const sold = await prisma.saleItem.findFirstOrThrow({ where: { saleId: result.saleId } });
  expect(sold).toMatchObject({
    discountAmount: new Prisma.Decimal("1.25"),
  });
  const saleJournal = await prisma.journalEntry.findFirstOrThrow({
    where: { storeId: store.id, sourceType: "SALE", sourceId: sold.saleId }, include: { lines: true },
  });
  const journalDelta = (lines: typeof saleJournal.lines) => lines.reduce(
    (sum, line) => sum.plus(line.debit).minus(line.credit), new Prisma.Decimal(0));
  expect(journalDelta(saleJournal.lines).toFixed(2)).toBe("0.00");
  await expectRedirect(cancelSale(formData({
    saleId: sold.saleId, saleItemId: sold.id, note: "Campaign cancellation",
  })), /NEXT_REDIRECT:\/sales\/history\?reversed=/);
  const reversal = await prisma.saleReturn.findFirstOrThrow({ where: { saleId: sold.saleId } });
  expect(reversal.total.toFixed(2)).toBe("11.25");
  const refundJournal = await prisma.journalEntry.findFirstOrThrow({
    where: { storeId: store.id, sourceType: "SALE_RETURN", sourceId: reversal.id }, include: { lines: true },
  });
  expect(journalDelta(refundJournal.lines).toFixed(2)).toBe("0.00");
  expect(await prisma.auditEvent.count({ where: { storeId: store.id, action: "SALE_CAMPAIGN_APPLIED" } })).toBe(2);
  await prisma.campaign.update({ where: { id: campaign.id }, data: { active: true, value: "50" } });
  const lossQuoteResponse = await requestCampaignOffer(new Request("http://localhost/api/sales/campaign-offer", {
    method: "POST", body: JSON.stringify({ items: [{ productId: product.id, quantity: "1" }], discount: "0" }),
  }));
  expect(lossQuoteResponse.status).toBe(200);
  const lossQuote = await lossQuoteResponse.json();
  const lossKey = randomUUID();
  const sellBelowCost = (approved?: boolean) => completeSale(lossKey, items, "CASH", undefined, "0", "7",
    undefined, undefined, { ...snapshot, discountTotal: "6.25", total: "6.25" },
    undefined, undefined, lossQuote.token, approved);
  expect(await sellBelowCost()).toMatchObject({ success: false, code: "CAMPAIGN_LOSS_APPROVAL_REQUIRED" });
  expect(await prisma.sale.count({ where: { storeId: store.id } })).toBe(2);
  expect(await sellBelowCost(true)).toMatchObject({ success: true, profitabilityWarning: true });
  expect(await prisma.auditEvent.count({ where: { storeId: store.id, action: "CAMPAIGN_LOSS_APPROVED" } })).toBe(1);
});

it("PostgreSQL bulk pricing rejects stale previews and records authorized changes once", async () => {
  const { owner, product, store } = await createFixture();
  const category = await prisma.category.create({ data: { storeId: store.id, name: "Bulk pricing" } });
  await prisma.product.update({ where: { id: product.id }, data: { categoryId: category.id, salePrice: "12.55" } });
  const input = { category: category.id, supplier: "", mode: "change", percent: "10", rounding: "0.05" };
  signIn(owner);
  const preview = await bulkPricePreview(prisma, store.id, input);
  expect(preview.rows[0].next).toBe("13.85");
  expect((await bulkPricePreview(prisma, (await createFixture()).store.id, input)).rows).toEqual([]);
  await prisma.product.update({ where: { id: product.id }, data: { salePrice: "15" } });
  const approval = formData({ confirm: "on", reason: "Synthetic increase" });
  await expectRedirect(applyBulkPrices(input, preview.fingerprint, approval), "/products/pricing?error=stale");
  const fresh = await bulkPricePreview(prisma, store.id, input);
  await expectRedirect(applyBulkPrices(input, fresh.fingerprint, approval), /NEXT_REDIRECT:\/products\/pricing\?saved=1&batch=[a-f0-9]{64}$/);
  await expectRedirect(applyBulkPrices(input, fresh.fingerprint, approval), "/products/pricing?error=stale");
  expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).salePrice.toFixed(2)).toBe("16.50");
  expect(await prisma.auditEvent.count({ where: { storeId: store.id, action: `PRODUCT_PRICE:${product.id}` } })).toBe(1);

  const other = await createFixture();
  const foreignBefore = (await prisma.product.findUniqueOrThrow({ where: { id: other.product.id } })).salePrice.toFixed(2);
  // Large catalog adjustment must not require batches of manual approvals.
  await prisma.product.createMany({ data: Array.from({ length: 103 }, (_, i) => ({
    storeId: store.id, name: `Bulk fixture ${i}`, salePrice: "12.55", purchasePrice: "7.00",
  })) });
  const entireCatalog = { ...input, category: "", all: "1", mode: "amount", percent: "2.50" };
  const fullPreview = await bulkPricePreview(prisma, store.id, entireCatalog);
  expect(fullPreview.rows.length).toBeGreaterThan(100);
  await expectRedirect(applyBulkPrices(entireCatalog, fullPreview.fingerprint, approval), /NEXT_REDIRECT:\/products\/pricing\?saved=1&batch=[a-f0-9]{64}$/);
  expect(await prisma.product.count({ where: { storeId: store.id, name: { startsWith: "Bulk fixture " }, salePrice: "15.05" } })).toBe(103);
  expect((await prisma.product.findUniqueOrThrow({ where: { id: other.product.id } })).salePrice.toFixed(2)).toBe(foreignBefore);
  const selected = await bulkPricePreview(prisma, store.id, { ...entireCatalog, all: "", ids: [product.id, other.product.id] });
  expect(selected.rows.map(row => row.id)).toEqual([product.id]);
});

it("PostgreSQL credit policy prevents unauthorized overrides and snapshots the due date", async () => {
  const { owner, cashier, customer, product } = await createFixture();
  await openTill(owner);
  await prisma.customer.update({ where: { id: customer.id }, data: { creditLimit: "1", creditPolicy: "APPROVAL", paymentTermDays: 21 } });
  const key = randomUUID();
  const sell = (approved?: boolean) => completeSale(key, [{ productId: product.id, quantity: 1 }], "CREDIT", customer.id, "0", "", undefined, undefined, undefined, undefined, approved);
  signIn(cashier);
  expect(await sell(true)).toMatchObject({ success: false, code: "CUSTOMER_CREDIT_APPROVAL_REQUIRED" });
  expect(await prisma.sale.count({ where: { customerId: customer.id } })).toBe(0);
  signIn(owner);
  expect(await sell()).toMatchObject({ success: false, code: "CUSTOMER_CREDIT_APPROVAL_REQUIRED" });
  const result = await sell(true);
  expect(result.success).toBe(true);
  expect(result).toMatchObject({ profitabilityWarning: true });
  const retry = await sell(true);
  expect(retry).toMatchObject({ success: true, saleId: result.success ? result.saleId : undefined });
  const entries = await prisma.customerLedgerEntry.findMany({ where: { customerId: customer.id } });
  expect(entries).toHaveLength(1);
  expect(entries[0].dueOn).not.toBeNull();
  expect(await prisma.auditEvent.count({ where: { storeId: owner.storeId, action: "CREDIT_LIMIT_APPROVED" } })).toBe(1);
  expect(await prisma.auditEvent.count({ where: { storeId: owner.storeId, action: "SALE_PROFITABILITY_WARNING" } })).toBe(1);
});

it("PostgreSQL customer statement respects Istanbul boundaries and store scope", async () => {
  const { owner, customer, store } = await createFixture();
  await prisma.customer.update({ where: { id: customer.id }, data: { balance: "8" } });
  await prisma.customerLedgerEntry.createMany({ data: [
    { storeId: store.id, customerId: customer.id, type: "CREDIT_SALE", amount: "10", balanceAfter: "10", createdAt: new Date("2026-12-17T20:59:59Z") },
    { storeId: store.id, customerId: customer.id, type: "PAYMENT", amount: "-3", balanceAfter: "7", createdAt: new Date("2026-12-17T21:00:00Z"), note: "=1+1 <script>" },
    { storeId: store.id, customerId: customer.id, type: "CREDIT_SALE", amount: "1", balanceAfter: "8", createdAt: new Date("2026-12-18T21:00:00Z") },
  ] });
  const request = new Request("http://localhost/statement?from=2026-12-18&to=2026-12-18");
  const context = { params: Promise.resolve({ id: customer.id }) };
  signIn(owner);
  const response = await exportCustomerStatement(request, context);
  expect(response.status).toBe(200);
  const csv = await response.text();
  expect(csv).toContain(";Açılış;;10,00;");
  expect(csv).toContain(";PAYMENT;-3,00;7,00;\"'=1+1 <script>\"");
  expect(csv).toContain(";Kapanış;;7,00;");
  expect(csv).not.toContain(";CREDIT_SALE;");
  const printable = await exportCustomerStatement(new Request(`${request.url}&format=print`), context);
  expect(printable.headers.get("content-type")).toContain("text/html");
  const html = await printable.text();
  expect(html).toContain("&lt;script&gt;");
  expect(html).not.toContain("<script>");
  expect(html).toContain("<td>Kapanış</td><td></td><td>7,00</td>");
  signIn((await createFixture()).owner);
  expect((await exportCustomerStatement(request, context)).status).toBe(404);
});

it("PostgreSQL customer statement product details preserve historical prices, balance and store isolation", async () => {
  const local = await createFixture();
  const foreign = await createFixture();
  const at = new Date("2026-12-18T12:00:00Z");
  const historicName = "=Geçmiş ürün <script>";
  async function createSale(f: typeof local, name: string) {
    return prisma.sale.create({
      data: { storeId: f.store.id, customerId: f.customer.id, userId: f.owner.id,
        paymentMethod: "CREDIT", total: "24", subtotal: "25", discountTotal: "1", createdAt: at,
        items: { create: { productId: f.product.id, productName: name, quantity: "2", unitPrice: "12.5",
          discountAmount: "1", lineTotal: "24" } } },
      include: { items: true },
    });
  }
  const sale = await createSale(local, historicName);
  const otherSale = await createSale(foreign, "Private foreign goods");
  const returned = await prisma.saleReturn.create({ data: {
    storeId: local.store.id, saleId: sale.id, userId: local.owner.id, type: "RETURN", method: "CREDIT",
    total: "12", createdAt: at, items: { create: { saleItemId: sale.items[0].id,
      productName: historicName, quantity: "1", lineTotal: "12" } },
  } });
  // The sale snapshot must not be re-priced from the current product catalog.
  await prisma.product.update({ where: { id: local.product.id }, data: { salePrice: "80", name: "Current renamed goods" } });
  const scope = { storeId: local.store.id, customerId: local.customer.id };
  await prisma.customer.update({ where: { id: local.customer.id }, data: { balance: "8" } });
  await prisma.customerLedgerEntry.createMany({ data: [
    { ...scope, type: "CREDIT_SALE", saleId: sale.id, amount: "24", balanceAfter: "24", createdAt: at },
    { ...scope, type: "SALE_RETURN", saleId: sale.id, saleReturnId: returned.id, amount: "-12", balanceAfter: "12", createdAt: new Date(at.getTime() + 1000) },
    { ...scope, type: "PAYMENT", saleId: sale.id, amount: "-5", balanceAfter: "7", createdAt: new Date(at.getTime() + 2000) },
    // Synthetic inconsistent legacy reference: never disclose a foreign document.
    { ...scope, type: "CREDIT_SALE", saleId: otherSale.id, amount: "1", balanceAfter: "8", createdAt: new Date(at.getTime() + 3000) },
  ] });
  signIn(local.owner);
  const context = { params: Promise.resolve({ id: local.customer.id }) };
  const base = "http://localhost/statement?from=2026-12-18&to=2026-12-18";
  const summary = await (await exportCustomerStatement(new Request(base), context)).text();
  const products = await (await exportCustomerStatement(new Request(base + "&detail=products"), context)).text();
  const detailed = await (await exportCustomerStatement(new Request(base + "&detail=full"), context)).text();
  expect(summary).not.toContain(historicName);
  expect(products).toContain("'=Geçmiş ürün <script> · 2 adet");
  expect(products).not.toContain("12,50 TL");
  expect(detailed).toContain("12,50 TL · İndirim 1,00 TL · Toplam 24,00 TL");
  expect(detailed).toContain("12,50 TL · Toplam 12,00 TL");
  expect(detailed.match(/Geçmiş ürün/g)).toHaveLength(2); // sale plus return, never payment
  for (const csv of [summary, products, detailed]) {
    expect(csv).toContain(";Kapanış;;8,00;");
    expect(csv).not.toContain("Private foreign goods");
    expect(csv).not.toContain("Current renamed goods");
  }
  const html = await (await exportCustomerStatement(new Request(base + "&format=print&detail=full"), context)).text();
  expect(html).toContain("Geçmiş ürün &lt;script&gt;");
  expect(html).not.toContain("<script>");
  expect((await exportCustomerStatement(new Request(base + "&detail=invalid"), context)).status).toBe(400);
  const page = textContent(await CustomerAccountPage({ params: context.params, searchParams: Promise.resolve({}) }));
  expect(page).toContain(historicName);
  expect(page).not.toContain("Private foreign goods");
  expect(page).not.toContain("Eski veresiye satışlarında verilen ürünler");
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

      const productCreditStart = migrations.indexOf("20261227000000_product_credit");
      expect(productCreditStart).toBeGreaterThan(featureStart);
      for (const migrationName of migrations.slice(featureStart, productCreditStart)) {
        const sql = await readFile(
          join(migrationRoot, migrationName, "migration.sql"),
          "utf8",
        );
        await admin.query(sql);
      }

      // Simulate an existing unpaid traditional customer account at the
      // precise boundary before the product-credit migrations.
      await admin.query(`
        INSERT INTO "Customer" (id,"storeId",name,balance,"updatedAt")
        VALUES ('legacy_customer','legacy_store','Legacy debtor',37.50,NOW());
        INSERT INTO "Sale" (id,"storeId","userId","customerId","paymentMethod",total,subtotal)
        VALUES ('legacy_credit_sale','legacy_store','legacy_user','legacy_customer','CREDIT',50,50);
        INSERT INTO "SalePayment" (id,"storeId","saleId",method,amount)
        VALUES ('legacy_credit_payment','legacy_store','legacy_credit_sale','CREDIT',50);
        INSERT INTO "SaleItem" (id,"saleId","productId","productName",quantity,"unitPrice","lineTotal")
        VALUES ('legacy_credit_item','legacy_credit_sale','legacy_product','Legacy product',4,12.50,50);
        INSERT INTO "CustomerLedgerEntry" (id,"storeId","customerId","userId","saleId",type,amount,"balanceAfter",method)
        VALUES ('legacy_debit','legacy_store','legacy_customer','legacy_user','legacy_credit_sale','CREDIT_SALE',50,50,'CREDIT');
        INSERT INTO "CustomerLedgerEntry" (id,"storeId","customerId","userId",type,amount,"balanceAfter",method)
        VALUES ('legacy_payment','legacy_store','legacy_customer','legacy_user','PAYMENT',-12.50,37.50,'CASH');
      `);
      for (const migrationName of migrations.slice(productCreditStart)) {
        const sql = await readFile(join(migrationRoot, migrationName, "migration.sql"), "utf8");
        await admin.query(sql);
      }

      const grandfathered = await admin.query('SELECT "saasLegacyAccess", "saasQuotaRevision"::text FROM "Store" WHERE id=$1', ["legacy_store"]);
      expect(grandfathered.rows).toEqual([{saasLegacyAccess:true,saasQuotaRevision:"0"}]);
      await admin.query(`INSERT INTO "Store" (id,name,"updatedAt") VALUES ('new_saas_store','New SaaS store',NOW())`);
      const newlyRegistered = await admin.query('SELECT "saasLegacyAccess", "saasQuotaRevision"::text FROM "Store" WHERE id=$1', ["new_saas_store"]);
      expect(newlyRegistered.rows).toEqual([{saasLegacyAccess:false,saasQuotaRevision:"0"}]);

      const preservedCustomer = await admin.query(`SELECT balance::text, "productCreditEnabled", "productCreditAgreementReference", "productCreditAgreedAt"
        FROM "Customer" WHERE id='legacy_customer'`);
      expect(preservedCustomer.rows).toEqual([{balance:"37.50",productCreditEnabled:false,productCreditAgreementReference:null,productCreditAgreedAt:null}]);
      const preservedLedger = await admin.query(`SELECT id, amount::text, "balanceAfter"::text, "productCreditSettlementId", "productCreditReversalOfId"
        FROM "CustomerLedgerEntry" WHERE "customerId"='legacy_customer' ORDER BY id`);
      expect(preservedLedger.rows).toEqual([
        {id:"legacy_debit",amount:"50.00",balanceAfter:"50.00",productCreditSettlementId:null,productCreditReversalOfId:null},
        {id:"legacy_payment",amount:"-12.50",balanceAfter:"37.50",productCreditSettlementId:null,productCreditReversalOfId:null},
      ]);
      expect((await admin.query('SELECT count(*)::int AS count FROM "ProductCreditLine"')).rows[0].count).toBe(0);
      expect((await admin.query(`SELECT relname, relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND relname IN ('ProductCreditLine','ProductCreditSettlement','ProductCreditSettlementLine') ORDER BY relname`)).rows).toEqual([
        {relname:"ProductCreditLine",relrowsecurity:true},
        {relname:"ProductCreditSettlement",relrowsecurity:true},
        {relname:"ProductCreditSettlementLine",relrowsecurity:true},
      ]);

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
  it("keeps quick POS collections idempotent and favorites store-scoped", async () => {
    const data = await createFixture();
    const other = await createFixture();
    await openTill(data.owner);
    signIn(data.cashier);
    expect(await completeSale(randomUUID(), [{ productId: data.product.id, quantity: 2 }], "CREDIT", data.customer.id))
      .toMatchObject({ success: true });
    await expect(savePosFavorites([data.product.id])).rejects.toThrow("NEXT_REDIRECT");
    signIn(data.owner);
    expect(await savePosFavorites([other.product.id])).toMatchObject({ success: false });
    expect(await savePosFavorites([data.product.id])).toMatchObject({ success: true });
    expect((await prisma.posFavoriteSet.findUniqueOrThrow({ where: { storeId: data.store.id } })).productIds).toEqual([data.product.id]);
    const request = formData({ customerId: data.customer.id, amount: "5.00", method: "CASH", note: "POS collection", idempotencyKey: randomUUID() });
    expect(await collectPosCustomerPayment(request)).toMatchObject({ success: true, balance: "20.00" });
    expect(await collectPosCustomerPayment(request)).toMatchObject({ success: true, balance: "20.00" });
    expect(await prisma.sale.count({ where: { storeId: data.store.id } })).toBe(1);
    expect(await prisma.customerLedgerEntry.count({ where: { storeId: data.store.id, type: "PAYMENT" } })).toBe(1);
    expect(await prisma.cashMovement.count({ where: { storeId: data.store.id, type: "CUSTOMER_PAYMENT" } })).toBe(1);
    const journals = await prisma.journalEntry.findMany({ where: { storeId: data.store.id, sourceType: "CUSTOMER_PAYMENT" }, include: { lines: true } });
    expect(journals).toHaveLength(1);
    expect(journals[0].lines.reduce((sum, line) => sum.add(line.debit), new Prisma.Decimal(0)).toFixed(2)).toBe("5.00");
    expect(journals[0].lines.reduce((sum, line) => sum.add(line.credit), new Prisma.Decimal(0)).toFixed(2)).toBe("5.00");
    expect(await collectPosCustomerPayment(formData({ customerId: other.customer.id, amount: "1", method: "CASH", idempotencyKey: randomUUID() }))).toMatchObject({ success: false });
    signIn(data.cashier);
    await expect(collectPosCustomerPayment(request)).rejects.toThrow("NEXT_REDIRECT");
  });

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


  it("scopes assistant aggregates, recognizes missing cost and does not treat credits as debt", async () => {
    const data = await createFixture();
    const foreign = await createFixture();
    for (const fixture of [data, foreign]) {
      await prisma.sale.create({
        data: {
          storeId: fixture.store.id, userId: fixture.owner.id, paymentMethod: "CASH", total: 25,
          items: { create: { productId: fixture.product.id, productName: fixture.product.name, quantity: 1, unitPrice: 25, lineTotal: 25 } },
        },
      });
    }
    await prisma.customer.createMany({ data: [
      { storeId: data.store.id, name: "Limit", balance: 95, creditLimit: 100 },
      { storeId: data.store.id, name: "Alacak", balance: -90 },
      { storeId: foreign.store.id, name: "Other", balance: 500, creditLimit: 100 },
    ] });
    const result = await getAssistantOverview(data.store.id, "today");
    expect(result.sales.netSales.toString()).toBe("25");
    expect(result.sales.unknownCostCount).toBe(1);
    expect(result.transactions).toBe(1);

    const trade = await getTradeExposure(data.store.id);
    expect(trade.customers._sum.balance?.toString()).toBe("95");
    expect(trade.limits).toEqual({ approaching: 1, exceeded: 0 });
    expect(await getOpenCashEstimate(data.store.id)).toBeNull();
    expect(await getExpenseAnomaly(data.store.id, result.calculatedAt)).toBeNull();
    expect(await getProductMarginReview(data.store.id, result.range.from, result.range.to))
      .toMatchObject([{ id: data.product.id, grossProfit: null }]);
    const methods = await getSalesByPayment(data.store.id, result.range.from, result.range.to);
    expect(methods.map(row => [row.method, row.total.toString()])).toEqual([["CASH", "25"]]);
    const comparison = await compareCompletedSales("7", data.store.id, new Date(+result.calculatedAt + 86_400_000));
    expect(comparison.current.toString()).toBe("25");
    expect(comparison.change).toBeNull();
    for (const [daysAgo, net] of [[2, 8], [1, 10]]) {
      await prisma.purchase.create({ data: {
        storeId: data.store.id, userId: data.owner.id, supplierId: data.supplier.id, total: net,
        createdAt: new Date(+result.calculatedAt - daysAgo * 86_400_000),
        items: { create: {
          productId: data.product.id, productName: data.product.name, unit: data.product.unit,
          quantity: 2, unitCost: net / 2, netAmount: net, lineTotal: net,
        } },
      } });
    }
    const plan = await estimatePurchasePlan(data.store.id, [
      { productId: data.product.id, quantity: "3" },
      { productId: foreign.product.id, quantity: "1" },
    ], "14.00", result.calculatedAt);
    expect(plan.total.toString()).toBe("0");
    expect(plan.lines[0]).toMatchObject({ price: { netUnitCost: "5.000000", costChanged: true }, fits: false });
    expect(plan.lines[0].estimated?.toString()).toBe("15");
    expect(plan.lines[1].price).toBeNull();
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
    expect(ownerDashboard).toContain("1 satış işlemi");
    expect(ownerDashboard).not.toContain("[object Object]");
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

    const staleDraft = await completeSale(randomUUID(),
      [{ productId: data.product.id, quantity: 2 }], "CASH", undefined, "0", "30.00",
      undefined, undefined, { products: [{ productId: data.product.id, unitPrice: "12.00", vatRate: "20" }],
        subtotal: "24.00", discountTotal: "0.00", total: "24.00" });
    expect(staleDraft).toMatchObject({ success: false, code: "SALE_PRICE_CHANGED" });
    expect(await prisma.sale.count({ where: { storeId: data.store.id } })).toBe(0);

    const cashArgs: Parameters<typeof completeSale> = [
      randomUUID(),
      [{ productId: data.product.id, quantity: 2 }],
      "CASH",
      undefined,
      "0",
      "30.00",
      undefined, undefined, { products: [{ productId: data.product.id, unitPrice: "12.50", vatRate: "20" }],
        subtotal: "25.00", discountTotal: "0.00", total: "25.00" },
    ];
    const cashSale = await completeSale(...cashArgs);
    expect(await completeSale(...cashArgs)).toMatchObject(cashSale);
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
    expect(customerAccount).toContain("Muhasebe bakiyesi yok₺0,00");
    expect(customerAccount).toContain("Bu müşteri TL bazlı eski veresiye sisteminde");
    expect(customerAccount).not.toContain("Eski veresiye satışlarında verilen ürünler");
    expect(customerAccount).toContain("Açıklama ve ürünler");
    expect(customerAccount).toContain("ürün kalemi");
    expect(customerAccount).toContain("12,50");
  });

  it("scopes POS device administration and staff assignments to one store", async () => {
    const first = await createFixture();
    const second = await createFixture();
    const name = new FormData();
    name.set("name", "Ön kasa");

    signIn(first.cashier);
    await expectRedirect(registerPosDevice(name), "/");

    signIn(first.owner);
    await registerPosDevice(name);
    const device = await prisma.posDevice.findFirstOrThrow({ where: { storeId: first.store.id } });
    expect(device.enrolledAt).toBeNull();

    const grant = new FormData();
    grant.set("deviceId", device.id);
    grant.set("userId", second.cashier.id);
    await expectRedirect(grantPosDeviceStaff(grant), "/pos-devices?error=unavailable");
    grant.set("userId", first.cashier.id);
    await grantPosDeviceStaff(grant);
    await grantPosDeviceStaff(grant);
    expect(await prisma.posDeviceStaff.count({ where: { deviceId: device.id } })).toBe(1);

    signIn(second.owner);
    await revokePosDeviceStaff(grant);
    expect((await prisma.posDeviceStaff.findFirstOrThrow({ where: { deviceId: device.id } })).revokedAt).toBeNull();
    await revokePosDevice(grant);
    expect((await prisma.posDevice.findUniqueOrThrow({ where: { id: device.id } })).revokedAt).toBeNull();

    signIn(first.owner);
    await revokePosDeviceStaff(grant);
    expect((await prisma.posDeviceStaff.findFirstOrThrow({ where: { deviceId: device.id } })).revokedAt).not.toBeNull();
    await grantPosDeviceStaff(grant);
    await revokePosDevice(grant);
    await revokePosDevice(grant);
    await expectRedirect(grantPosDeviceStaff(grant), "/pos-devices?error=unavailable");
    expect(await prisma.auditEvent.count({
      where: { storeId: first.store.id, action: "POS_DEVICE_REVOKED" },
    })).toBe(1);
  });

  it("keeps the original offline seller across a different online session and rejects tampering and revocation", async () => {
    const data = await createFixture();
    await openTill(data.owner);
    const till = await prisma.cashSession.findFirstOrThrow({ where: { storeId: data.store.id, closedAt: null } });
    const binding = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const device = await prisma.posDevice.create({ data: { name: "Signed device", storeId: data.store.id,
      enrolledAt: new Date(), bindingKey: JSON.stringify(binding.publicKey.export({ format: "jwk" })) } });
    await prisma.posDeviceStaff.create({
      data: { deviceId: device.id, storeId: data.store.id, userId: data.cashier.id },
    });
    const signing = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const key = JSON.stringify(signing.publicKey.export({ format: "jwk" }));
    const credentialId = randomUUID();
    const now = Date.now();
    const expiresAt = now + 60 * 60_000;
    await prisma.offlineCredential.create({
      data: { id: credentialId, deviceId: device.id, storeId: data.store.id, userId: data.cashier.id,
        credentialId: randomUUID(), publicKey: Buffer.from([1]), signingKey: key,
        authVersion: data.cashier.authVersion, expiresAt: new Date(expiresAt) },
    });
    const grant = issueOfflineGrant({
      id: credentialId, deviceId: device.id, storeId: data.store.id, userId: data.cashier.id,
      userName: data.cashier.name, authVersion: data.cashier.authVersion,
      issuedAt: now, expiresAt, signingKey: key,
    });
    function envelope(override?: { grant: string; createdAt: string }) {
      const id = randomUUID();
      const sale: SignedOfflineSale = {
        grant: override?.grant ?? grant, createdAt: override?.createdAt ?? new Date().toISOString(), signature: "",
        request: { idempotencyKey: id, storeId: data.store.id, userId: data.cashier.id,
          deviceId: device.id, cashSessionId: till.id, payload: {
            items: [{ productId: data.product.id, quantity: 1 }], paymentMethod: "CASH",
            discountInput: "0", cashReceivedInput: "15.00",
            financialSnapshot: { products: [{ productId: data.product.id, unitPrice: "12.50", vatRate: "20.00" }],
              subtotal: "12.50", discountTotal: "0.00", total: "12.50" },
          } },
      };
      sale.signature = sign("sha256", Buffer.from(saleSigningMessage(sale)),
        { key: signing.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
      const ephemeral = generateKeyPairSync("x25519");
      const shared = diffieHellman({ privateKey: ephemeral.privateKey,
        publicKey: createPublicKey({ key: offlineServerKeys().encryption, format: "jwk" }) });
      const secret = Buffer.from(hkdfSync("sha256", shared, Buffer.alloc(0), Buffer.from("offline-sale-v1"), 32));
      const iv = Buffer.from(randomUUID().replaceAll("-", "").slice(0, 24), "hex");
      const cipher = createCipheriv("aes-256-gcm", secret, iv);
      cipher.setAAD(Buffer.from(id));
      const ciphertext = Buffer.concat([cipher.update(JSON.stringify(sale)), cipher.final(), cipher.getAuthTag()]);
      return { id, ephemeralKey: ephemeral.publicKey.export({ format: "jwk" }).x!,
        iv: iv.toString("base64url"), ciphertext: ciphertext.toString("base64url") };
    }
    const submit = (body: ReturnType<typeof envelope>) => postSealedSale(new Request("http://localhost/api/offline/sealed-sales",
      { method: "POST", body: JSON.stringify(body) }));
    async function deviceStatus() {
      const timestamp = Date.now();
      const nonce = randomUUID();
      const signature = sign("sha256", Buffer.from(JSON.stringify([device.id, timestamp, nonce])),
        { key: binding.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
      const response = await postDeviceStatus(new Request("http://localhost/api/offline/device-status", {
        method: "POST", body: JSON.stringify({ deviceId: device.id, timestamp, nonce, signature }),
      }));
      expect(response.status).toBe(200);
      return readAuthorizationValue((await response.json()).status) as {
        revoked: string[]; deviceRevoked: boolean;
      };
    }
    // B (owner) is now online; A (cashier) remains the cryptographically verified seller.
    signIn(data.owner);
    const body = envelope();
    const [first, concurrentRetry] = await Promise.all([submit(body), submit(body)]);
    expect(first.status).toBe(200);
    expect(concurrentRetry.status).toBe(200);
    const result = await first.json() as { saleId: string };
    expect((await prisma.sale.findUniqueOrThrow({ where: { id: result.saleId } })).userId).toBe(data.cashier.id);
    expect((await submit(body)).status).toBe(200);
    expect(await prisma.sale.count({ where: { storeId: data.store.id } })).toBe(1);
    expect(await prisma.cashMovement.count({ where: { saleId: result.saleId } })).toBe(1);
    expect(await prisma.journalEntry.count({ where: { storeId: data.store.id, sourceId: result.saleId } })).toBe(1);
    expect((await deviceStatus()).revoked).not.toContain(credentialId);
    expect((await submit({ ...body, ciphertext: body.ciphertext.slice(0, -5) + "AAAAA" })).status).toBe(400);

    const expiredId = randomUUID();
    const expiredAt = now - 60 * 60_000;
    await prisma.offlineCredential.create({
      data: { id: expiredId, deviceId: device.id, storeId: data.store.id, userId: data.cashier.id,
        credentialId: randomUUID(), publicKey: Buffer.from([1]), signingKey: key,
        authVersion: data.cashier.authVersion, expiresAt: new Date(expiredAt) },
    });
    const expired = envelope({
      grant: issueOfflineGrant({ id: expiredId, storeId: data.store.id, deviceId: device.id,
        userId: data.cashier.id, userName: data.cashier.name, authVersion: data.cashier.authVersion,
        signingKey: key, issuedAt: now - 2 * 60 * 60_000, expiresAt: expiredAt }),
      createdAt: new Date(now - 90 * 60_000).toISOString(),
    });
    const expiredResponse = await submit(expired);
    expect(expiredResponse.status).toBe(409);
    expect(await expiredResponse.json()).toMatchObject({ code: "OFFLINE_AUTHORIZATION_EXPIRED" });

    await prisma.posDeviceStaff.updateMany({ where: { deviceId: device.id }, data: { revokedAt: new Date() } });
    expect((await deviceStatus()).revoked).toContain(credentialId);
    const revokedStaffSale = envelope();
    expect((await submit(revokedStaffSale)).status).toBe(409);
    expect((await prisma.offlineReceipt.findUniqueOrThrow({ where: { id: revokedStaffSale.id } })).state).toBe("REVIEW");
    await prisma.posDevice.update({ where: { id: device.id }, data: { revokedAt: new Date() } });
    expect((await deviceStatus()).deviceRevoked).toBe(true);
    const revokedDeviceSale = envelope();
    expect((await submit(revokedDeviceSale)).status).toBe(409);
    expect(await prisma.sale.count({ where: { storeId: data.store.id } })).toBe(1);
    expect((await prisma.posDevice.findUniqueOrThrow({ where: { id: device.id } })).lastOfflineAt).not.toBeNull();
    expect(await prisma.offlineReceipt.count({ where: { storeId: data.store.id } })).toBe(4);
    signIn(data.owner);
    await reviewOfflineReceipt(formData({
      receiptId: revokedStaffSale.id, decision: "REJECT", note: "Yetki kaldırıldığı için inceleme sonrası reddedildi.",
    }));
    expect((await prisma.offlineReceipt.findUniqueOrThrow({ where: { id: revokedStaffSale.id } })).state).toBe("REJECTED");
    expect(await prisma.sale.count({ where: { storeId: data.store.id } })).toBe(1);
  });

  it("synchronizes offline sales without duplicate financial records", async () => {
    const data = await createFixture();
    await openTill(data.owner);
    signIn(data.cashier);

    const till = await prisma.cashSession.findFirstOrThrow({
      where: {
        storeId: data.store.id,
        closedAt: null,
      },
    });

    const key = randomUUID();
    const items = [{ productId: data.product.id, quantity: 2 }];

    const snapshot = {
      products: [{
        productId: data.product.id,
        unitPrice: "12.50",
        vatRate: "20.00",
      }],
      subtotal: "25.00",
      discountTotal: "0.00",
      total: "25.00",
    };

    const submit = (
      requestKey = key,
      financial = snapshot,
      sessionId = till.id,
    ) => completeSale(
      requestKey,
      items,
      "CASH",
      undefined,
      "0",
      "30.00",
      undefined,
      sessionId,
      financial,
    );

    const sale = await submit();

    expect(sale).toMatchObject({
      success: true,
      total: "25.00",
      changeDue: "5.00",
    });

    if (!sale.success) throw new Error(sale.error);

    const retry = await submit();

    expect(retry).toMatchObject({
      success: true,
      saleId: sale.saleId,
    });

    const wrongPrice = await submit(randomUUID(), {
      ...snapshot,
      products: [{
        ...snapshot.products[0],
        unitPrice: "13.00",
      }],
    });

    expect(wrongPrice).toMatchObject({
      success: false,
      code: "OFFLINE_FINANCIAL_CONFLICT",
    });

    const wrongVat = await submit(randomUUID(), {
      ...snapshot,
      products: [{
        ...snapshot.products[0],
        vatRate: "10.00",
      }],
    });

    expect(wrongVat).toMatchObject({
      success: false,
      code: "OFFLINE_FINANCIAL_CONFLICT",
    });

    const wrongTotal = await submit(randomUUID(), {
      ...snapshot,
      total: "24.00",
    });

    expect(wrongTotal).toMatchObject({
      success: false,
      code: "OFFLINE_FINANCIAL_CONFLICT",
    });

    const wrongSession = await submit(
      randomUUID(),
      snapshot,
      "invalid-session",
    );

    expect(wrongSession).toMatchObject({
      success: false,
      code: "OFFLINE_CASH_SESSION_CONFLICT",
    });

    const changedRequest = await submit(key, {
      ...snapshot,
      total: "24.00",
    });

    expect(changedRequest.success).toBe(false);

    expect(await prisma.sale.count({
      where: { storeId: data.store.id },
    })).toBe(1);

    expect(await prisma.cashMovement.count({
      where: { saleId: sale.saleId },
    })).toBe(1);

    expect(await prisma.journalEntry.count({
      where: {
        storeId: data.store.id,
        sourceType: "SALE",
      },
    })).toBe(1);

    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });

    expect(inventory.quantity.toFixed(3)).toBe("8.000");
  });

  it("does not oversell when ten offline device requests sync the same product concurrently", async () => {
    const data = await createFixture();
    await openTill(data.owner);
    signIn(data.cashier);
    const till = await prisma.cashSession.findFirstOrThrow({
      where: { storeId: data.store.id, closedAt: null },
    });

    const send = (deviceId: string, idempotencyKey: string) => postOfflineSale(new Request("http://localhost/api/offline/sales", {
      method: "POST",
      body: JSON.stringify({
        storeId: data.store.id,
        userId: data.cashier.id,
        deviceId,
        idempotencyKey,
        cashSessionId: till.id,
        payload: {
          items: [{ productId: data.product.id, quantity: 6 }],
          paymentMethod: "CASH",
          discountInput: "0",
          cashReceivedInput: "75.00",
          financialSnapshot: {
            products: [{ productId: data.product.id, unitPrice: "12.50", vatRate: "20.00" }],
            subtotal: "75.00",
            discountTotal: "0.00",
            total: "75.00",
          },
        },
      }),
    }));

    const devices = Array.from({ length: 10 }, () => ({ deviceId: randomUUID(), idempotencyKey: randomUUID() }));
    const responses = await Promise.all(devices.map(device => send(device.deviceId, device.idempotencyKey)));
    expect(responses.map(response => response.status).sort()).toEqual([200, ...Array<number>(9).fill(409)]);
    const winner = devices[responses.findIndex(response => response.ok)];
    const accepted = await responses.find(response => response.ok)?.json();
    for (const response of responses.filter(response => response.status === 409)) {
      expect(await response.json()).toMatchObject({ code: "INSUFFICIENT_STOCK" });
    }
    const repeated = await send(winner.deviceId, winner.idempotencyKey);
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({ saleId: accepted.saleId });
    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { productId: data.product.id },
    });
    expect(inventory.quantity.toFixed(3)).toBe("4.000");
    const scope = { storeId: data.store.id };
    expect(await prisma.sale.count({ where: scope })).toBe(1);
    expect(await prisma.cashMovement.count({ where: { ...scope, type: "SALE" } })).toBe(1);
    expect(await prisma.journalEntry.count({ where: { ...scope, sourceType: "SALE" } })).toBe(1);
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
          idempotencyKey: randomUUID(),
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
    expect(supplierDetail).toContain("Tedarikçiye borç₺5,00");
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

      const missingKey = formData(payload);
      missingKey.delete("idempotencyKey");
      await expectRedirect(createPurchase(missingKey), "/purchases?error=validation");
      await Promise.all([
        expectRedirect(createPurchase(formData(payload)), "/purchases?created="),
        expectRedirect(createPurchase(formData(payload)), "/purchases?created="),
      ]);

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
      const stockMoves = await prisma.stockMovement.findMany({
        where: { storeId: data.store.id, purchaseId: purchase.id },
      });
      expect(stockMoves).toHaveLength(1);
      expect(stockMoves[0].quantityChange.toFixed(3)).toBe("10.000");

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

  it("rolls back an unpayable purchase and accepts its key after recovery and in another store", async () => {
    const data = await createFixture();
    signIn(data.manager);
    const makePurchase = (fixture: typeof data, payment: string) => formData({
      supplierId: fixture.supplier.id,
      invoiceNumber: "ROLLBACK-INVOICE",
      idempotencyKey: "rollback-purchase-master-01",
      paymentChannel: "CASH",
      paidAmount: payment,
      items: JSON.stringify([{
        productId: fixture.product.id,
        quantity: "5",
        unitCost: "100",
        vatRate: "20",
        priceIncludesVat: false,
        discountAmount: "0",
      }]),
    });

    await expectRedirect(
      createPurchase(makePurchase(data, "100")),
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

    await openTill(data.owner);
    signIn(data.manager);
    await expectRedirect(createPurchase(makePurchase(data, "100")), "/purchases?created=");
    const other = await createFixture();
    await openTill(other.owner);
    signIn(other.manager);
    await expectRedirect(createPurchase(makePurchase(other, "200")), "/purchases?created=");

    const fingerprints = [];
    for (const [fixture, paid, due] of [[data, "100.00", "500.00"], [other, "200.00", "400.00"]] as const) {
      const where = { storeId: fixture.store.id };
      const invoices = await prisma.purchase.findMany({ where });
      expect(invoices).toHaveLength(1);
      expect(invoices[0].idempotencyKey).toBe("rollback-purchase-master-01");
      fingerprints.push(invoices[0].requestFingerprint);
      expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: fixture.product.id } })).quantity.toFixed(3)).toBe("15.000");
      const stock = await prisma.stockMovement.findMany({ where });
      expect(stock).toHaveLength(1);
      expect(stock[0].quantityChange.toFixed(3)).toBe("5.000");
      expect((await prisma.supplier.findUniqueOrThrow({ where: { id: fixture.supplier.id } })).balance.toFixed(2)).toBe(due);
      const ledger = await prisma.supplierLedgerEntry.findMany({ where, orderBy: { amount: "asc" } });
      expect(ledger.map(entry => entry.amount.toFixed(2))).toEqual([`-${paid}`, "600.00"]);
      const cash = await prisma.cashMovement.findMany({ where });
      expect(cash.map(entry => entry.amount.toFixed(2))).toEqual([`-${paid}`]);
      const journals = await prisma.journalEntry.findMany({ where, include: { lines: true } });
      expect(journals).toHaveLength(2);
      for (const journal of journals) {
        expect(journal.lines.reduce((net, line) => net.plus(line.debit).minus(line.credit), new Prisma.Decimal(0)).isZero()).toBe(true);
      }
    }
    expect(new Set(fingerprints).size).toBe(2);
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

  it("PostgreSQL confirms concurrent cash command retries and rejects stale till and actor scopes", async () => {
    const data = await createFixture();
    const session = await openTill(data.owner);
    const storeId = data.store.id;
    signIn(data.owner);
    await expectRedirect(createExpenseCategory(formData({ name: "Recovery expense" })), "/cash?category=created");
    const category = await prisma.expenseCategory.findFirstOrThrow({ where: { storeId, name: "Recovery expense" } });
    const expenseScope = { storeId, userId: data.owner.id, kind: "expense" as const, sessionId: session.id };
    const movementScope = { ...expenseScope, kind: "movement" as const };
    const expense = { idempotencyKey: randomUUID(), categoryId: category.id, amount: "10.00", method: "CASH", note: "Recovery expense" };
    const movement = { idempotencyKey: randomUUID(), amount: "5.00", operation: "BANK_IN", note: "Recovery movement" };
    const expenseResults = await Promise.all([0, 1].map(() => recordExpense(formData(expense), expenseScope)));
    expect(expenseResults).toEqual([0, 1].map(() => ({ status: "confirmed", key: expense.idempotencyKey })));
    const movementResults = await Promise.all([0, 1].map(() => recordCashAdjustment(formData(movement), movementScope)));
    expect(movementResults).toEqual([0, 1].map(() => ({ status: "confirmed", key: movement.idempotencyKey })));
    expect(await recordExpense(formData({ ...expense, amount: "11.00" }), expenseScope)).toMatchObject({ status: "unresolved", reason: "idempotency" });
    await expectRedirect(closeCashSession(formData({ sessionId: session.id, countedAmount: "95.00" })), "/cash?closed=1");
    await openTill(data.owner);
    expect(await recordExpense(formData(expense), expenseScope)).toMatchObject({ status: "confirmed" });
    expect(await recordCashAdjustment(formData(movement), movementScope)).toMatchObject({ status: "confirmed" });
    expect(await recordExpense(formData({ ...expense, idempotencyKey: randomUUID() }), expenseScope)).toMatchObject({ status: "rejected", reason: "session-changed" });
    expect(await recordCashAdjustment(formData({ ...movement, idempotencyKey: randomUUID() }), movementScope)).toMatchObject({ status: "rejected", reason: "session-changed" });
    signIn(data.manager);
    expect(await recordExpense(formData(expense), expenseScope)).toMatchObject({ status: "unresolved", reason: "scope" });
    expect(await recordCashAdjustment(formData(movement), movementScope)).toMatchObject({ status: "unresolved", reason: "scope" });
    expect(await prisma.expense.count({ where: { storeId } })).toBe(1);
    expect(await prisma.cashMovement.count({ where: { storeId } })).toBe(2);
    expect(await prisma.journalEntry.count({ where: { storeId, idempotencyKey: { in: [`EXPENSE_REQUEST:${expense.idempotencyKey}`, `CASH_ADJUSTMENT_REQUEST:${movement.idempotencyKey}`] } } })).toBe(2);
  });

  it("PostgreSQL rejects replayed partial returns even when enough quantity remains", async () => {
    const data = await createFixture();
    const storeId = data.store.id;
    await openTill(data.owner);
    signIn(data.owner);
    const sale = await completeSale(randomUUID(), [{ productId: data.product.id, quantity: 3 }], "CREDIT", data.customer.id);
    if (!sale.success) throw new Error(sale.error);
    const item = await prisma.saleItem.findFirstOrThrow({ where: { saleId: sale.saleId } });
    const request = { saleId: sale.saleId, saleItemId: item.id, [`quantity_${item.id}`]: "1" };
    await expectRedirect(submitReturn(formData(request)), "/sales/history?error=validation");
    const results = await Promise.allSettled([0, 0].map(returnVersion => submitReturn(formData({
      ...request, returnVersion: String(returnVersion),
    }))));
    const outcomes = results.map(result => result.status === "rejected" ? String(result.reason) : "fulfilled");
    expect(outcomes.filter(result => result.includes("?reversed="))).toHaveLength(1);
    expect(outcomes.filter(result => result.includes("?error=sale"))).toHaveLength(1);
    await expectRedirect(submitReturn(formData({ ...request, returnVersion: "0" })), "/sales/history?error=sale");
    expect(await prisma.saleReturn.count({ where: { saleId: sale.saleId } })).toBe(1);
    expect(await prisma.journalEntry.count({ where: { storeId, sourceType: "SALE_RETURN" } })).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } })).balance.toFixed(2)).toBe("25.00");
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } })).quantity.toString()).toBe("8");
    expect(await prisma.cashMovement.count({ where: { storeId } })).toBe(0);
    await expectRedirect(submitReturn(formData({ ...request, returnVersion: "1", [`quantity_${item.id}`]: "2" })), /\?reversed=/);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } })).balance.toFixed(2)).toBe("0.00");
  });

  it("PostgreSQL preserves the last unit and posts exactly once under 1, 2, 5 and 10 concurrent POS action callers", async () => {
    const data = await createFixture();
    const storeId = data.store.id;
    await openTill(data.owner);
    signIn(data.cashier);
    await prisma.$executeRaw`
      INSERT INTO "Product" (id, "storeId", name, "salePrice", "updatedAt")
      SELECT ${storeId} || '-load-' || n, ${storeId}, 'Load product ' || n, 12.50, NOW()
      FROM generate_series(1, 19999) AS n
    `;
    expect(await prisma.product.count({ where: { storeId } })).toBe(20_000);

    for (const callers of [1, 2, 5, 10]) {
      const durations: number[] = [];
      for (let wave = 0; wave < 10; wave++) {
        await prisma.inventory.update({ where: { productId: data.product.id }, data: { quantity: 1 } });
        const keys = Array.from({ length: callers }, () => randomUUID());
        const execute = async (key: string) => {
          const startedAt = performance.now();
          const result = await completeSale(key, [{ productId: data.product.id, quantity: 1 }], "CASH", undefined, "0", "12.50");
          durations.push(performance.now() - startedAt);
          return result;
        };
        const results = await Promise.all(keys.map(execute));
        const winner = results.findIndex(result => result.success);
        expect(results.filter(result => result.success)).toHaveLength(1);
        for (const result of results) {
          if (!result.success) expect(JSON.stringify(result)).toMatch(/stok/i);
        }
        const retry = await execute(keys[winner]);
        expect(retry).toEqual(results[winner]);
        durations.pop();
        const inventory = await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } });
        expect(inventory.quantity.isZero()).toBe(true);
      }
      durations.sort((a, b) => a - b);
      const percentile = (fraction: number) => Number(durations[Math.ceil(durations.length * fraction) - 1].toFixed(2));
      process.stdout.write("POS_ACTION_LOAD " + JSON.stringify({
        callers, samples: durations.length, p50Ms: percentile(0.50), p95Ms: percentile(0.95), p99Ms: percentile(0.99),
      }) + "\n");
    }

    expect(await prisma.sale.count({ where: { storeId } })).toBe(40);
    expect(await prisma.stockMovement.count({ where: { storeId, type: "SALE" } })).toBe(40);
    const journals = await prisma.journalEntry.findMany({ where: { storeId, sourceType: "SALE" }, include: { lines: true } });
    expect(journals).toHaveLength(40);
    for (const { lines } of journals) {
      const difference = lines.reduce((sum, line) => sum.plus(line.debit).minus(line.credit), new Prisma.Decimal(0));
      expect(difference.isZero()).toBe(true);
    }
    expect(await prisma.cashMovement.count({ where: { storeId, saleId: { not: null } } })).toBe(40);
  }, 120_000);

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

    // Kasa kapalıyken veresiye satış da engellenmeli.
    const creditResult = await completeSale(
      randomUUID(),
      [{ productId: noTill.product.id, quantity: 1 }],
      "CREDIT",
      noTill.customer.id,
    );

    expect(creditResult).toMatchObject({
      success: false,
      error: "Satış almadan önce kasa oturumu açın.",
    });

    expect(await prisma.sale.count({
      where: { storeId: noTill.store.id },
    })).toBe(0);

    expect(await prisma.journalEntry.count({
      where: { storeId: noTill.store.id },
    })).toBe(0);

    expect(await prisma.cashMovement.count({
      where: { storeId: noTill.store.id },
    })).toBe(0);

    const customer = await prisma.customer.findUniqueOrThrow({
      where: { id: noTill.customer.id },
    });

    expect(customer.balance.toFixed(2)).toBe("0.00");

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
    const saleDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(saleARecord.createdAt);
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
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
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

  it("returns the authenticated store catalog and open cash session for every sales role", async () => {
    const own = await createFixture();
    const foreign = await createFixture();

    const cashSession = await prisma.cashSession.create({
      data: {
        storeId: own.store.id,
        openedByUserId: own.owner.id,
        openingAmount: "100.00",
      },
    });

    const salesUsers = [
      { user: own.owner, role: "OWNER" },
      { user: own.manager, role: "MANAGER" },
      { user: own.cashier, role: "CASHIER" },
    ] as const;

    for (const { user, role } of salesUsers) {
      signIn(user);

      const response = await getOfflineCatalog();

      expect(response.status).toBe(200);

      const body = await response.json();

      expect(body.scope.storeId).toBe(own.store.id);
      expect(body.scope.userId).toBe(user.id);
      expect(body.scope.role).toBe(role);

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

      expect(body.cashSession).toMatchObject({
        id: cashSession.id,
        openingAmount: "100",
      });

      expect(body.categories).toBeDefined();

      expect(
        body.customers.some(
          (customer: { id: string }) => customer.id === own.customer.id,
        ),
      ).toBe(true);

      expect(
        body.customers.some(
          (customer: { id: string }) => customer.id === foreign.customer.id,
        ),
      ).toBe(false);

      if (role === "CASHIER") {
        expect(body.suppliers).toHaveLength(0);
      } else {
        expect(
          body.suppliers.some(
            (supplier: { id: string }) => supplier.id === own.supplier.id,
          ),
        ).toBe(true);

        expect(
          body.suppliers.some(
            (supplier: { id: string }) => supplier.id === foreign.supplier.id,
          ),
        ).toBe(false);
      }

      const product = body.products.find(
        (item: { id: string }) => item.id === own.product.id,
      );

      if (role === "CASHIER") {
        expect(product.purchasePrice).toBeNull();
        expect(product.averageCost).toBeNull();
        expect(product.inventoryValue).toBeNull();
      } else {
        expect(product.purchasePrice).toBe("7");
      }
    }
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


describe("PostgreSQL assistant campaign accuracy", () => {
  const startsAt = new Date("2026-12-10T00:00:00Z");
  const endsAt = new Date("2026-12-15T00:00:00Z");
  const now = new Date("2026-12-16T12:00:00Z");

  async function setup() {
    const f = await createFixture();
    await prisma.campaign.create({
      data: {
        storeId: f.store.id,
        productId: f.product.id,
        name: "Campaign regression",
        startsAt,
        endsAt,
        minimumQuantity: "1",
        kind: "PERCENT",
        value: "10",
      },
    });

    async function sale(at: string, cost: string | null = "60", voided = false) {
      return prisma.sale.create({
        data: {
          storeId: f.store.id,
          userId: f.owner.id,
          paymentMethod: "CASH",
          total: "120",
          subtotal: "120",
          status: voided ? "VOIDED" : "COMPLETED",
          createdAt: new Date(at),
          items: {
            create: {
              productId: f.product.id,
              productName: f.product.name,
              quantity: "2",
              unitPrice: "60",
              vatRate: "20",
              lineTotal: "120",
              costAmount: cost,
            },
          },
        },
        include: { items: true },
      });
    }

    async function refund(
      original: Awaited<ReturnType<typeof sale>>,
      at: string,
      full = false,
    ) {
      return prisma.saleReturn.create({
        data: {
          storeId: f.store.id,
          userId: f.owner.id,
          saleId: original.id,
          type: full ? "CANCELLATION" : "RETURN",
          method: "CASH",
          total: full ? "120" : "60",
          createdAt: new Date(at),
          items: {
            create: {
              saleItemId: original.items[0].id,
              productName: f.product.name,
              quantity: full ? "2" : "1",
              lineTotal: full ? "120" : "60",
            },
          },
        },
      });
    }

    async function result() {
      const rows = await reviewCompletedCampaigns(f.store.id, now);
      expect(rows).toHaveLength(1);
      return Object.fromEntries(
        (rows[0].performance ?? []).map(row => [
          row.period,
          {
            revenue: row.revenue.toString(),
            profit: row.profit?.toString() ?? null,
          },
        ]),
      );
    }

    return { sale, refund, result };
  }

  it("nets full cancellation to zero", async () => {
    const f = await setup();
    const sale = await f.sale("2026-12-11T12:00:00Z", "60", true);
    await f.refund(sale, "2026-12-12T12:00:00Z", true);
    expect((await f.result()).during).toEqual({
      revenue: "0", profit: "0",
    });
  });

  it("deducts partial returns and proportional costs", async () => {
    const f = await setup();
    const sale = await f.sale("2026-12-11T12:00:00Z");
    await f.refund(sale, "2026-12-12T12:00:00Z");
    expect((await f.result()).during).toEqual({
      revenue: "50", profit: "20",
    });
  });

  it("assigns sales and returns to their own periods", async () => {
    const f = await setup();
    const sale = await f.sale("2026-12-09T12:00:00Z");
    await f.refund(sale, "2026-12-11T12:00:00Z");
    expect(await f.result()).toEqual({
      before: { revenue: "100", profit: "40" },
      during: { revenue: "-50", profit: "-20" },
    });
  });

  it("uses half-open campaign boundaries", async () => {
    const f = await setup();
    await f.sale("2026-12-04T23:59:59Z");
    await f.sale("2026-12-05T00:00:00Z");
    await f.sale("2026-12-10T00:00:00Z");
    await f.sale("2026-12-15T00:00:00Z");
    expect(await f.result()).toEqual({
      before: { revenue: "100", profit: "40" },
      during: { revenue: "100", profit: "40" },
    });
  });

  it("preserves unknown profit when cost is missing", async () => {
    const f = await setup();
    await f.sale("2026-12-11T12:00:00Z", null);
    expect((await f.result()).during).toEqual({
      revenue: "100", profit: null,
    });
  });

  it("isolates campaign results between stores", async () => {
    const first = await setup();
    const second = await setup();
    await first.sale("2026-12-11T12:00:00Z");
    await second.sale("2026-12-11T12:00:00Z");
    await second.sale("2026-12-12T12:00:00Z");
    expect((await first.result()).during).toEqual({
      revenue: "100", profit: "40",
    });
    expect((await second.result()).during).toEqual({
      revenue: "200", profit: "80",
    });
  });
});


describe("PostgreSQL assistant liquidity accuracy", () => {
  const now = new Date("2026-12-28T12:00:00Z");

  async function setup() {
    const f = await createFixture();

    const rent = await prisma.expenseCategory.create({
      data: { storeId: f.store.id, name: "Rent" },
    });

    const utilities = await prisma.expenseCategory.create({
      data: { storeId: f.store.id, name: "Utilities" },
    });

    async function budget(
      month: string,
      amount: string,
      categoryId = rent.id,
      fixed = true,
      recurring = true,
    ) {
      await prisma.monthlyPlan.upsert({
        where: { storeId_month: { storeId: f.store.id, month } },
        create: { storeId: f.store.id, month },
        update: {},
      });

      await prisma.expenseBudget.create({
        data: {
          storeId: f.store.id,
          month,
          categoryId,
          amount,
          fixed,
          recurring,
        },
      });
    }

    async function expense(
      amount: string,
      at: string,
      categoryId = rent.id,
    ) {
      await prisma.expense.create({
        data: {
          storeId: f.store.id,
          userId: f.owner.id,
          categoryId,
          amount,
          method: "CASH",
          createdAt: new Date(at),
        },
      });
    }

    async function result(drawer: string | null = "1000") {
      const { getOperatingLiquidity } = await import(
        "@/lib/smart-assistant/finance"
      );
      return getOperatingLiquidity(f.store.id, now, drawer, true);
    }

    return { budget, expense, result, rent, utilities };
  }

  it("deducts actual expenses from fixed monthly budgets", async () => {
    const f = await setup();
    await f.budget("2026-12", "300");
    await f.budget("2027-01", "200");
    await f.expense("100", "2026-12-15T12:00:00Z");

    const r = (await f.result()).horizons[0];

    expect(r.budgetCoverage.complete).toBe(true);
    expect(r.budgets?.current.toString()).toBe("200");
    expect(r.budgets?.future.toString()).toBe("200");
    expect(r.expenses?.toString()).toBe("400");
    expect(r.purchaseCapacity?.toString()).toBe("600");
  });

  it("does not let category overruns erase other obligations", async () => {
    const f = await setup();
    await f.budget("2026-12", "100");
    await f.budget("2026-12", "200", f.utilities.id);
    await f.budget("2027-01", "100");
    await f.expense("150", "2026-12-15T12:00:00Z");

    const r = (await f.result()).horizons[0];

    expect(r.budgets?.overrun.toString()).toBe("50");
    expect(r.budgets?.current.toString()).toBe("200");
    expect(r.expenses?.toString()).toBe("300");
    expect(r.purchaseCapacity?.toString()).toBe("700");
  });

  it("blocks capacity when a required month is missing", async () => {
    const f = await setup();
    await f.budget("2026-12", "300");

    const r = (await f.result()).horizons[0];

    expect(r.budgetCoverage.complete).toBe(false);
    expect(r.budgetCoverage.missingMonths).toEqual(["2027-01"]);
    expect(r.expenses).toBeNull();
    expect(r.purchaseCapacity).toBeNull();
  });

  it("excludes nonfixed budgets and future expenses", async () => {
    const f = await setup();
    await f.budget("2026-12", "300");
    await f.budget("2027-01", "200");
    await f.budget("2026-12", "900", f.utilities.id, false);
    await f.expense("100", "2026-12-29T12:00:00Z");

    const r = (await f.result()).horizons[0];

    expect(r.budgets?.spent.toString()).toBe("0");
    expect(r.expenses?.toString()).toBe("500");
  });

  it("preserves unknown cash and clamps negative capacity", async () => {
    const f = await setup();
    await f.budget("2026-12", "300");
    await f.budget("2027-01", "200");

    const unknown = (await f.result(null)).horizons[0];
    const deficit = (await f.result("100")).horizons[0];

    expect(unknown.purchaseCapacity).toBeNull();
    expect(deficit.stress?.toString()).toBe("-400");
    expect(deficit.purchaseCapacity?.toString()).toBe("0");
  });

  it("isolates expense budgets between stores", async () => {
    const first = await setup();
    const second = await setup();

    await first.budget("2026-12", "100");
    await first.budget("2027-01", "100");
    await second.budget("2026-12", "400");
    await second.budget("2027-01", "300");

    expect((await first.result()).horizons[0].expenses?.toString()).toBe("200");
    expect((await second.result()).horizons[0].expenses?.toString()).toBe("700");
  });
});


describe("PostgreSQL assistant RLS security", () => {
  it("denies direct proof access to an unprivileged database role", async () => {
    const f = await createFixture();
    const proofId = randomUUID();

    await prisma.assistantDraftConsumption.create({
      data: {
        proofId,
        storeId: f.store.id,
        userId: f.owner.id,
        orderId: randomUUID(),
        expiresAt: new Date(Date.now() + 1800000),
      },
    });

    await prisma.$executeRawUnsafe(
      'CREATE ROLE assistant_rls_test NOLOGIN NOSUPERUSER NOBYPASSRLS'
    );

    try {
      await prisma.$executeRawUnsafe(
        'GRANT USAGE ON SCHEMA public TO assistant_rls_test'
      );
      await prisma.$executeRawUnsafe(
        'GRANT SELECT, INSERT, UPDATE, DELETE ON "AssistantDraftConsumption" TO assistant_rls_test'
      );

      await prisma.$transaction(async tx => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE assistant_rls_test');

        const identity = await tx.$queryRaw<{ role: string }[]>`
          SELECT current_user::text AS role
        `;
        expect(identity[0].role).toBe("assistant_rls_test");

        const rows = await tx.assistantDraftConsumption.findMany({
          where: { proofId },
        });
        expect(rows).toHaveLength(0);

        const updated = await tx.assistantDraftConsumption.updateMany({
          where: { proofId },
          data: { expiresAt: new Date() },
        });
        expect(updated.count).toBe(0);

        const deleted = await tx.assistantDraftConsumption.deleteMany({
          where: { proofId },
        });
        expect(deleted.count).toBe(0);
      });

      await expect(
        prisma.$transaction(async tx => {
          await tx.$executeRawUnsafe('SET LOCAL ROLE assistant_rls_test');
          await tx.$executeRaw`
            INSERT INTO "AssistantDraftConsumption"
              ("proofId", "storeId", "userId", "orderId", "expiresAt")
            VALUES
              (${randomUUID()}, ${f.store.id}, ${f.owner.id},
               ${randomUUID()}, ${new Date()})
          `;
        })
      ).rejects.toThrow(/row-level security/i);

      const preserved = await prisma.assistantDraftConsumption.findUnique({
        where: { proofId },
      });
      expect(preserved).not.toBeNull();
    } finally {
      await prisma.$executeRawUnsafe('DROP OWNED BY assistant_rls_test');
      await prisma.$executeRawUnsafe('DROP ROLE assistant_rls_test');
    }
  });
});


describe("PostgreSQL assistant expense anomaly accuracy", () => {
  const now = new Date("2026-12-25T12:00:00Z");

  async function setup() {
    const f = await createFixture();
    const category = await prisma.expenseCategory.create({
      data: { storeId: f.store.id, name: "Anomaly-" + randomUUID() },
    });

    const expense = (day: number, amount: string, time = "12:00:00Z") =>
      prisma.expense.create({
        data: {
          storeId: f.store.id,
          categoryId: category.id,
          userId: f.owner.id,
          amount,
          createdAt: new Date(`2026-12-${String(day).padStart(2, "0")}T${time}`),
        },
      });

    return { f, expense };
  }

  it("detects a spike against a stable daily baseline", async () => {
    const { f, expense } = await setup();

    for (let day = 5; day <= 23; day++) {
      await expense(day, "100");
    }

    await expense(24, "350");

    const result = await getExpenseAnomaly(f.store.id, now);

    expect(result?.actual.toString()).toBe("350");
    expect(result?.baseline.toString()).toBe("100");
    expect(result?.days).toBe(18);
    expect(result?.direction).toBe("up");
  });

  it("does not flag normal daily spending", async () => {
    const { f, expense } = await setup();

    for (let day = 5; day <= 24; day++) {
      await expense(day, "100");
    }

    expect(await getExpenseAnomaly(f.store.id, now)).toBeNull();
  });

  it("rejects insufficient observation history", async () => {
    const { f, expense } = await setup();

    for (let day = 15; day <= 23; day++) {
      await expense(day, "100");
    }

    await expense(24, "1000");

    expect(await getExpenseAnomaly(f.store.id, now)).toBeNull();
  });

  it("includes zero-expense days inside the observation window", async () => {
    const { f, expense } = await setup();

    for (let day = 5; day <= 23; day += 2) {
      await expense(day, "100");
    }

    await expense(24, "500");

    const result = await getExpenseAnomaly(f.store.id, now);

    expect(result?.days).toBe(18);
    expect(result?.baseline.toString()).toBe("50");
    expect(result?.actual.toString()).toBe("500");
  });

  it("uses Istanbul midnight and excludes the current day", async () => {
    const { f, expense } = await setup();

    for (let day = 5; day <= 23; day++) {
      await expense(day, "100");
    }

    await expense(23, "200", "21:00:00Z");
    await expense(24, "150", "20:59:59Z");
    await expense(24, "9000", "21:00:00Z");
    await expense(25, "9000");

    const result = await getExpenseAnomaly(f.store.id, now);

    expect(result?.actual.toString()).toBe("350");
    expect(result?.baseline.toString()).toBe("100");
  });

  it("isolates expense observations between stores", async () => {
    const a = await setup();
    const b = await setup();

    for (let day = 5; day <= 23; day++) {
      await a.expense(day, "100");
      await b.expense(day, "100");
    }

    await a.expense(24, "500");
    await b.expense(24, "100");

    expect((await getExpenseAnomaly(a.f.store.id, now))?.actual.toString()).toBe("500");
    expect(await getExpenseAnomaly(b.f.store.id, now)).toBeNull();
  });
});

it("PostgreSQL activates product credit only for eligible customers and rejects foreign previews", async () => {
  const { activateProductCredit } = await import("@/lib/product-credit/activation");
  const { previewCustomerProductCredit } = await import("@/app/(workspace)/customers/product-credit-actions");
  const data = await createFixture();
  const foreign = await createFixture();
  const scope = { storeId: data.store.id, customerId: data.customer.id, actorUserId: data.owner.id };
  await expect(prisma.$transaction(tx => activateProductCredit(tx, scope, ""))).rejects.toThrow("PRODUCT_CREDIT_AGREEMENT_REQUIRED");
  await expect(prisma.$transaction(tx => activateProductCredit(tx, { ...scope, customerId: foreign.customer.id }, "TEST-AGREEMENT"))).rejects.toThrow("CUSTOMER_NOT_FOUND");
  await prisma.$transaction(tx => activateProductCredit(tx, scope, "TEST-AGREEMENT"));
  const customer = await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } });
  expect(customer.productCreditEnabled).toBe(true);
  expect(customer.productCreditAgreementReference).toBe("TEST-AGREEMENT");
  expect(customer.balance.isZero()).toBe(true);
  await expect(prisma.$transaction(tx => activateProductCredit(tx, scope, "OTHER"))).rejects.toThrow("ALREADY_ENABLED");
  signIn(foreign.owner);
  expect((await previewCustomerProductCredit(data.customer.id, [])).ok).toBe(false);
  signIn(data.cashier);
  await expectRedirect(previewCustomerProductCredit(data.customer.id, []), "/");
});

it("PostgreSQL rejects unsupported product credit tenders without any financial or stock writes", async () => {
  const { activateProductCredit } = await import("@/lib/product-credit/activation");
  const data = await createFixture();
  const scope = { storeId: data.store.id };
  await prisma.$transaction(tx => activateProductCredit(tx, { ...scope, customerId: data.customer.id, actorUserId: data.owner.id }, "TEST-AGREEMENT"));
  const till = await openTill(data.owner);
  signIn(data.cashier);
  const snapshot = async () => ({
    sales: await prisma.sale.count({ where: scope }),
    movements: await prisma.cashMovement.count({ where: scope }),
    journal: await prisma.journalEntry.count({ where: scope }),
    ledger: await prisma.customerLedgerEntry.count({ where: scope }),
    productCredit: await prisma.productCreditLine.count({ where: scope }),
    inventory: await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } }),
    balance: (await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } })).balance,
  });
  const before = await snapshot();
  const key = randomUUID();
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await completeSale(key, [{ productId: data.product.id, quantity: 2 }], "MIXED", data.customer.id, "0", "10.00", [
      { method: "CASH", amount: "10.00" }, { method: "CREDIT", amount: "15.00" },
    ])).toMatchObject({ success: false, code: "PRODUCT_CREDIT_UNSUPPORTED_SALE" });
    expect(await snapshot()).toEqual(before);
  }
  const offlineKey = randomUUID();
  const request = () => new Request("http://localhost/api/offline/sales", {
    method: "POST", body: JSON.stringify({ idempotencyKey: offlineKey, cashSessionId: till.id,
      storeId: data.store.id, userId: data.cashier.id, deviceId: randomUUID(),
      payload: { items: [{ productId: data.product.id, quantity: 2 }], paymentMethod: "CREDIT", customerId: data.customer.id,
        discountInput: "0", cashReceivedInput: "", financialSnapshot: {
          products: [{ productId: data.product.id, unitPrice: "12.50", vatRate: "20" }], subtotal: "25.00", discountTotal: "0", total: "25.00",
        } } }),
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await postOfflineSale(request());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ success: false, code: "PRODUCT_CREDIT_UNSUPPORTED_SALE" });
    expect(await snapshot()).toEqual(before);
  }
});

it("PostgreSQL registers product credit sales and recalculates remaining quantities at fresh catalog prices", async () => {
  const { activateProductCredit } = await import("@/lib/product-credit/activation");
  const { previewProductCreditSettlement } = await import("@/lib/product-credit/settlement-preview");
  const data = await createFixture();
  const scope = { storeId: data.store.id, customerId: data.customer.id, actorUserId: data.owner.id };
  await prisma.store.update({ where: { id: scope.storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.inventory.update({ where: { productId: data.product.id }, data: { averageCost: "7", inventoryValue: "70" } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, scope.storeId);
    await createTestOpeningJournal(tx, { storeId: scope.storeId, userId: data.owner.id, description: "Product credit opening stock", sourceType: "OPENING_BALANCE", idempotencyKey: randomUUID(), lines: [{ accountCode: "153", debit: "70" }, { accountCode: "500", credit: "70" }] });
    await activateProductCredit(tx, scope, "TEST-PRODUCT-AGREEMENT");
  });
  await openTill(data.owner, "0.00");
  const sale = await completeSale(randomUUID(), [{ productId: data.product.id, quantity: 4 }], "CREDIT", data.customer.id);
  if (!sale.success) throw new Error(sale.error);
  const line = await prisma.productCreditLine.findFirstOrThrow({ where: { storeId: scope.storeId, customerId: scope.customerId } });
  expect(line.remainingQuantity.toFixed(3)).toBe("4.000");
  expect(line.remainingOriginalAmount.toFixed(2)).toBe("50.00");
  const { archiveCustomer } = await import("@/app/(workspace)/customers/actions");
  await expectRedirect(archiveCustomer(formData({ customerId: scope.customerId })), `/customers/${scope.customerId}?error=productCreditArchive`);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: scope.customerId } })).active).toBe(true);
  const ordinaryPayment = await collectPosCustomerPayment(formData({ customerId: scope.customerId, amount: "10.00", method: "CASH", idempotencyKey: randomUUID() }));
  expect(ordinaryPayment.success).toBe(false);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: scope.customerId } })).balance.toFixed(2)).toBe("50.00");
  const selections = [{ id: line.id, quantity: "2" }];
  const quote = () => prisma.$transaction(tx => previewProductCreditSettlement(tx, scope.storeId, scope.customerId, selections));
  const before = await quote();
  expect(before.collectedAmount.toFixed(2)).toBe("25.00");
  const { settleCustomerProductCredit } = await import("@/app/(workspace)/customers/product-credit-actions");
  const key = randomUUID();
  const paid = await settleCustomerProductCredit(scope.customerId, selections, "25.00", before.quoteFingerprint, "CASH", key);
  expect(paid.ok).toBe(true);
  if (!paid.ok) throw new Error(paid.error);
  const linkedLedger = await prisma.customerLedgerEntry.findFirstOrThrow({ where: { productCreditSettlementId: paid.id } });
  expect(linkedLedger.customerId).toBe(scope.customerId);
  expect(linkedLedger.storeId).toBe(scope.storeId);
  expect(linkedLedger.amount.toFixed(2)).toBe("-25.00");
  expect(linkedLedger.type).toBe("PAYMENT");

  expect(await settleCustomerProductCredit(scope.customerId, selections, "25.00", before.quoteFingerprint, "CASH", key)).toEqual(paid);
  expect(await prisma.productCreditSettlement.count({ where: { storeId: scope.storeId, customerId: scope.customerId } })).toBe(1);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: scope.customerId } })).balance.toFixed(2)).toBe("25.00");
  expect((await prisma.productCreditLine.findUniqueOrThrow({ where: { id: line.id } })).remainingQuantity.toFixed(3)).toBe("2.000");

  await prisma.product.update({ where: { id: data.product.id }, data: { salePrice: "20" } });
  const after = await quote();
  expect(after.collectedAmount.toFixed(2)).toBe("40.00");
  expect(after.originalAmount.toFixed(2)).toBe("25.00");
  expect(after.quoteFingerprint).not.toBe(before.quoteFingerprint);
  expect((await settleCustomerProductCredit(scope.customerId, selections, "25.00", before.quoteFingerprint, "CASH", randomUUID())).ok).toBe(false);
  expect(await prisma.productCreditSettlement.count({ where: { storeId: scope.storeId, customerId: scope.customerId } })).toBe(1);

  expect((await settleCustomerProductCredit(scope.customerId, selections, "40.00", after.quoteFingerprint, "CASH", randomUUID())).ok).toBe(false);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: scope.customerId } })).balance.toFixed(2)).toBe("25.00");
  expect((await prisma.productCreditLine.findUniqueOrThrow({ where: { id: line.id } })).remainingQuantity.toFixed(3)).toBe("2.000");

  // Once the catalog returns to the original price, a concurrent CARD retry
  // must post exactly one settlement, customer movement and balanced journal.
  await prisma.product.update({ where: { id: data.product.id }, data: { salePrice: "12.50" } });
  const finalQuote = await quote();
  const cardKey = randomUUID();
  const payCard = (requestKey: string) => settleCustomerProductCredit(scope.customerId, selections, "25.00", finalQuote.quoteFingerprint, "CARD", requestKey);
  const [first, retry] = await Promise.all([payCard(cardKey), payCard(cardKey)]);
  expect(first.ok).toBe(true);
  if (!first.ok) throw new Error(first.error);
  expect(retry).toEqual(first);
  expect((await payCard(randomUUID())).ok).toBe(false);
  expect(await prisma.productCreditSettlement.count({ where: { storeId: scope.storeId, customerId: scope.customerId } })).toBe(2);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: scope.customerId } })).balance.toFixed(2)).toBe("0.00");
  const closed = await prisma.productCreditLine.findUniqueOrThrow({ where: { id: line.id } });
  expect(closed.remainingQuantity.toFixed(3)).toBe("0.000");
  expect(closed.remainingOriginalAmount.toFixed(2)).toBe("0.00");
  const cardLedger = await prisma.customerLedgerEntry.findFirstOrThrow({ where: { productCreditSettlementId: first.id } });
  expect(cardLedger.amount.toFixed(2)).toBe("-25.00");
  expect(cardLedger.method).toBe("CARD");
  const cardMovement = await prisma.cashMovement.findUniqueOrThrow({ where: { customerLedgerEntryId: cardLedger.id } });
  expect(cardMovement.amount.toFixed(2)).toBe("25.00");
  expect(cardMovement.method).toBe("CARD");
  const reconciliation = await prisma.$transaction(tx => getAccountingReconciliation(tx, scope.storeId));
  expect(reconciliation.productCredit).toEqual({ invalidLines: 0, invalidCustomers: 0, invalidSettlements: 0 });
  // An isolated deliberate mismatch must be detected rather than netted out.
  await prisma.$transaction(async tx => {
    await tx.cashMovement.update({ where: { id: cardMovement.id }, data: { amount: "24.00" } });
    expect((await getAccountingReconciliation(tx, scope.storeId)).productCredit.invalidSettlements).toBe(1);
    await tx.cashMovement.update({ where: { id: cardMovement.id }, data: { amount: "25.00" } });
  });
  const journals = await prisma.journalEntry.findMany({ where: { storeId: scope.storeId, sourceType: "CUSTOMER_PAYMENT", sourceId: cardLedger.id }, include: { lines: { include: { account: true } } } });
  expect(journals).toHaveLength(1);
  expect(journals[0].lines.map(l => [l.account.code, l.debit.toFixed(2), l.credit.toFixed(2)]).sort()).toEqual([["108", "25.00", "0.00"], ["120", "0.00", "25.00"]]);
  expect(await prisma.customerLedgerEntry.count({ where: { storeId: scope.storeId, customerId: scope.customerId, type: "PAYMENT" } })).toBe(2);
  // Even a direct role with explicit table privileges must be denied by RLS.
  await prisma.$executeRawUnsafe('CREATE ROLE product_credit_rls_test NOLOGIN NOSUPERUSER NOBYPASSRLS');
  try {
    await prisma.$executeRawUnsafe('GRANT USAGE ON SCHEMA public TO product_credit_rls_test');
    await prisma.$executeRawUnsafe('GRANT SELECT, INSERT, UPDATE, DELETE ON "ProductCreditLine", "ProductCreditSettlement", "ProductCreditSettlementLine" TO product_credit_rls_test');
    await prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE product_credit_rls_test');
      expect(await tx.productCreditLine.count({ where: { id: line.id } })).toBe(0);
      expect(await tx.productCreditSettlement.count({ where: { id: paid.id } })).toBe(0);
      expect(await tx.productCreditSettlementLine.count({ where: { settlementId: paid.id } })).toBe(0);
      expect((await tx.productCreditLine.updateMany({ where: { id: line.id }, data: { remainingOriginalAmount: "0" } })).count).toBe(0);
      expect((await tx.productCreditSettlementLine.deleteMany({ where: { settlementId: paid.id } })).count).toBe(0);
      expect((await tx.productCreditSettlement.deleteMany({ where: { id: paid.id } })).count).toBe(0);
    });
    await expect(prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE product_credit_rls_test');
      await tx.$executeRaw`
        INSERT INTO "ProductCreditSettlement" (id,"storeId","customerId","actorUserId","idempotencyKey","requestFingerprint",method,"originalAmount","collectedAmount")
        VALUES (${randomUUID()},${scope.storeId},${scope.customerId},${scope.actorUserId},${randomUUID()},'test','CASH',1,1)
      `;
    })).rejects.toThrow(/row-level security/i);
    expect(await prisma.productCreditSettlement.count({ where: { storeId: scope.storeId, customerId: scope.customerId } })).toBe(2);
    expect(await prisma.productCreditSettlementLine.count({ where: { settlementId: paid.id } })).toBe(1);
  } finally {
    await prisma.$executeRawUnsafe('DROP OWNED BY product_credit_rls_test');
    await prisma.$executeRawUnsafe('DROP ROLE product_credit_rls_test');
  }
  await expectRedirect(archiveCustomer(formData({ customerId: scope.customerId })), `/customers/${scope.customerId}?archived=1`);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: scope.customerId } })).active).toBe(false);
  if (process.env.RESET_DATABASE_URL) {
    const target = new URL(process.env.RESET_DATABASE_URL);
    const testDatabase = new URL(process.env.DATABASE_URL!);
    expect(target.hostname).toBe("127.0.0.1");
    expect(target.host).toBe(testDatabase.host);
    expect(target.pathname).toBe(testDatabase.pathname);
    expect(target.pathname).toMatch(/^\/akilli_bakkal_acceptance_test_[a-f0-9]{12}$/);
    const reset = (flags: string[]) => promisify(execFile)(process.execPath,
      ["--import", "tsx", "scripts/production-data-reset.ts", `--store=${scope.storeId}`, ...flags]);
    const plan = JSON.parse((await reset(["--dry-run"])).stdout);
    expect(plan.counts).toMatchObject({ ProductCreditLine: 1, ProductCreditSettlement: 2, ProductCreditSettlementLine: 2 });
    const applied = JSON.parse((await reset(["--apply", `--confirm=${plan.confirm}`])).stdout);
    expect(applied.verifiedBackup).toBeTruthy();
    expect(applied.remaining).toMatchObject({ ProductCreditLine: 0, ProductCreditSettlement: 0, ProductCreditSettlementLine: 0 });
    const empty = await prisma.$transaction(tx => getAccountingReconciliation(tx, scope.storeId));
    expect(empty.productCredit).toEqual({ invalidLines: 0, invalidCustomers: 0, invalidSettlements: 0 });
    expect(empty.customers.difference.isZero()).toBe(true);
  }
});


it("PostgreSQL returns unpaid product credit using original invoice principal and cancels the remainder", async () => {
  const { activateProductCredit } = await import("@/lib/product-credit/activation");
  const { previewProductCreditSettlement } = await import("@/lib/product-credit/settlement-preview");
  const { settleCustomerProductCredit } = await import("@/app/(workspace)/customers/product-credit-actions");
  const data = await createFixture();
  const foreign = await createFixture();
  const scope = { storeId: data.store.id, customerId: data.customer.id, actorUserId: data.owner.id };
  await prisma.store.update({ where: { id: scope.storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.inventory.update({ where: { productId: data.product.id }, data: { averageCost: "7", inventoryValue: "70" } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, scope.storeId);
    await createTestOpeningJournal(tx, { storeId: scope.storeId, userId: data.owner.id, description: "Product credit returns opening", sourceType: "OPENING_BALANCE", idempotencyKey: randomUUID(), lines: [{ accountCode: "153", debit: "70" }, { accountCode: "500", credit: "70" }] });
    await activateProductCredit(tx, scope, "TEST-RETURN-AGREEMENT");
  });
  await openTill(data.owner, "0.00");
  const sale = await completeSale(randomUUID(), [{ productId: data.product.id, quantity: 4 }], "CREDIT", scope.customerId);
  if (!sale.success) throw new Error(sale.error);
  const item = await prisma.saleItem.findFirstOrThrow({ where: { saleId: sale.saleId } });
  const line = await prisma.productCreditLine.findUniqueOrThrow({ where: { saleItemId: item.id } });
  const selections = [{ id: line.id, quantity: "4" }];
  const originalQuote = await prisma.$transaction(tx => previewProductCreditSettlement(tx, scope.storeId, scope.customerId, selections));
  const partial = { saleId: sale.saleId, returnVersion: "0", saleItemId: item.id, [`quantity_${item.id}`]: "1" };
  signIn(foreign.owner);
  await expectRedirect(submitReturn(formData(partial)), "/sales/history?error=sale");
  signIn(data.owner);
  await prisma.product.update({ where: { id: data.product.id }, data: { salePrice: "20" } });
  await expectRedirect(submitReturn(formData(partial)), /NEXT_REDIRECT:\/sales\/history\?reversed=/);
  expect(await prisma.sale.findUniqueOrThrow({ where: { id: sale.saleId } })).toMatchObject({ status: "PARTIALLY_RETURNED", returnVersion: 1 });
  const remaining = await prisma.productCreditLine.findUniqueOrThrow({ where: { id: line.id } });
  expect(remaining.remainingQuantity.toFixed(3)).toBe("3.000");
  expect(remaining.remainingOriginalAmount.toFixed(2)).toBe("37.50");
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: scope.customerId } })).balance.toFixed(2)).toBe("37.50");
  expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } })).quantity.toFixed(3)).toBe("7.000");
  const partialReturn = await prisma.saleReturn.findFirstOrThrow({ where: { saleId: sale.saleId } });
  expect(partialReturn.total.toFixed(2)).toBe("12.50");
  expect(partialReturn.method).toBe("CREDIT");
  await expectRedirect(submitReturn(formData(partial)), "/sales/history?error=sale");
  expect((await settleCustomerProductCredit(scope.customerId, selections, "50.00", originalQuote.quoteFingerprint, "CASH", randomUUID())).ok).toBe(false);

  await expectRedirect(submitCancellation(formData({ saleId: sale.saleId, returnVersion: "1", saleItemId: item.id, note: "Kalan ürünler iade edildi" })), /NEXT_REDIRECT:\/sales\/history\?reversed=/);
  const closed = await prisma.productCreditLine.findUniqueOrThrow({ where: { id: line.id } });
  expect(closed.remainingQuantity.toFixed(3)).toBe("0.000");
  expect(closed.remainingOriginalAmount.toFixed(2)).toBe("0.00");
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: scope.customerId } })).balance.isZero()).toBe(true);
  expect(await prisma.sale.findUniqueOrThrow({ where: { id: sale.saleId } })).toMatchObject({ status: "VOIDED", returnVersion: 2 });
  expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } })).quantity.toFixed(3)).toBe("10.000");
  expect(await prisma.saleReturn.count({ where: { storeId: scope.storeId, saleId: sale.saleId } })).toBe(2);
  expect(await prisma.cashMovement.count({ where: { storeId: scope.storeId, type: { in: ["RETURN", "CUSTOMER_PAYMENT"] } } })).toBe(0);
  expect((await prisma.customerLedgerEntry.aggregate({ where: { storeId: scope.storeId, customerId: scope.customerId }, _sum: { amount: true } }))._sum.amount?.toFixed(2)).toBe("0.00");
  const reconciliation = await prisma.$transaction(tx => getAccountingReconciliation(tx, scope.storeId));
  expect(reconciliation.customers.difference.isZero()).toBe(true);
  expect(reconciliation.stock.difference.isZero()).toBe(true);
  expect(reconciliation.journalDifference.isZero()).toBe(true);
  expect(reconciliation.invalidJournalCount).toBe(0);
  expect(reconciliation.productCredit).toEqual({ invalidLines: 0, invalidCustomers: 0, invalidSettlements: 0 });
});

it("PostgreSQL blocks returns of partly paid product credit lines without changing stock, balance or return state", async () => {
  const { activateProductCredit } = await import("@/lib/product-credit/activation");
  const { previewProductCreditSettlement } = await import("@/lib/product-credit/settlement-preview");
  const { settleCustomerProductCredit } = await import("@/app/(workspace)/customers/product-credit-actions");
  const data = await createFixture();
  const scope = { storeId: data.store.id, customerId: data.customer.id, actorUserId: data.owner.id };
  await prisma.store.update({ where: { id: scope.storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.inventory.update({ where: { productId: data.product.id }, data: { averageCost: "7", inventoryValue: "70" } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, scope.storeId);
    await createTestOpeningJournal(tx, { storeId: scope.storeId, userId: data.owner.id, description: "Product credit paid return opening", sourceType: "OPENING_BALANCE", idempotencyKey: randomUUID(), lines: [{ accountCode: "153", debit: "70" }, { accountCode: "500", credit: "70" }] });
    await activateProductCredit(tx, scope, "TEST-PAID-RETURN-AGREEMENT");
  });
  await openTill(data.owner, "0.00");
  const sale = await completeSale(randomUUID(), [{ productId: data.product.id, quantity: 4 }], "CREDIT", scope.customerId);
  if (!sale.success) throw new Error(sale.error);
  const item = await prisma.saleItem.findFirstOrThrow({ where: { saleId: sale.saleId } });
  const line = await prisma.productCreditLine.findUniqueOrThrow({ where: { saleItemId: item.id } });
  const selections = [{ id: line.id, quantity: "1" }];
  const quote = await prisma.$transaction(tx => previewProductCreditSettlement(tx, scope.storeId, scope.customerId, selections));
  expect((await settleCustomerProductCredit(scope.customerId, selections, "12.50", quote.quoteFingerprint, "CASH", randomUUID())).ok).toBe(true);
  await expectRedirect(submitReturn(formData({ saleId: sale.saleId, returnVersion: "0", saleItemId: item.id, [`quantity_${item.id}`]: "1" })), "/sales/history?error=productCreditReturn");
  await expectRedirect(submitCancellation(formData({ saleId: sale.saleId, returnVersion: "0", saleItemId: item.id, note: "Paid line cancellation" })), "/sales/history?error=productCreditReturn");
  expect(await prisma.sale.findUniqueOrThrow({ where: { id: sale.saleId } })).toMatchObject({ status: "COMPLETED", returnVersion: 0 });
  expect(await prisma.saleReturn.count({ where: { storeId: scope.storeId, saleId: sale.saleId } })).toBe(0);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: scope.customerId } })).balance.toFixed(2)).toBe("37.50");
  const remaining = await prisma.productCreditLine.findUniqueOrThrow({ where: { id: line.id } });
  expect(remaining.remainingQuantity.toFixed(3)).toBe("3.000");
  expect(remaining.remainingOriginalAmount.toFixed(2)).toBe("37.50");
  expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } })).quantity.toFixed(3)).toBe("6.000");
  expect(await prisma.journalEntry.count({ where: { storeId: scope.storeId, sourceType: "SALE_RETURN" } })).toBe(0);
  expect(await prisma.cashMovement.count({ where: { storeId: scope.storeId, type: "RETURN" } })).toBe(0);
});



it("PostgreSQL reverses a confirmed same-price CASH product settlement append-only and restores due debt and return eligibility", async () => {
  const { activateProductCredit } = await import("@/lib/product-credit/activation");
  const { previewProductCreditSettlement } = await import("@/lib/product-credit/settlement-preview");
  const { settleCustomerProductCredit } = await import("@/app/(workspace)/customers/product-credit-actions");
  const { reverseCustomerProductCredit } = await import("@/app/(workspace)/customers/product-credit-reversal-actions");
  const { allocateCustomerDebt } = await import("@/lib/customer-credit");
  const data = await createFixture();
  const foreign = await createFixture();
  const scope = { storeId: data.store.id, customerId: data.customer.id, actorUserId: data.owner.id };
  await prisma.store.update({ where: { id: scope.storeId }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
  await prisma.inventory.update({ where: { productId: data.product.id }, data: { averageCost: "7", inventoryValue: "70" } });
  await prisma.customer.update({ where: { id: scope.customerId }, data: { paymentTermDays: 10 } });
  await prisma.$transaction(async tx => {
    await ensureTestAccounts(tx, scope.storeId);
    await createTestOpeningJournal(tx, { storeId: scope.storeId, userId: data.owner.id, description: "Product reversal opening", sourceType: "OPENING_BALANCE", idempotencyKey: randomUUID(), lines: [{ accountCode: "153", debit: "70" }, { accountCode: "500", credit: "70" }] });
    await activateProductCredit(tx, scope, "TEST-CASH-REVERSAL");
  });
  const session = await openTill(data.owner, "0.00");
  const sale = await completeSale(randomUUID(), [{ productId: data.product.id, quantity: 4 }], "CREDIT", scope.customerId);
  if (!sale.success) throw new Error(sale.error);
  const item = await prisma.saleItem.findFirstOrThrow({ where: { saleId: sale.saleId } });
  const line = await prisma.productCreditLine.findUniqueOrThrow({ where: { saleItemId: item.id } });
  const selections = [{ id: line.id, quantity: "1" }];
  const quote = await prisma.$transaction(tx => previewProductCreditSettlement(tx, scope.storeId, scope.customerId, selections));
  const settled = await settleCustomerProductCredit(scope.customerId, selections, "12.50", quote.quoteFingerprint, "CASH", randomUUID());
  expect(settled.ok).toBe(true);
  if (!settled.ok) throw new Error(settled.error);
  const original = await prisma.customerLedgerEntry.findFirstOrThrow({ where: { productCreditSettlementId: settled.id } });
  const key = randomUUID();
  const form = (requestKey: string = key, reason = "Confirmed mistaken cash collection", confirmed = true) => formData({
    customerId: scope.customerId, settlementId: settled.id, idempotencyKey: requestKey, reason,
    ...(confirmed ? { refundConfirmed: "on" } : {}),
  });
  const path = "/customers/" + scope.customerId;
  await expectRedirect(reverseCustomerProductCredit(form(key, "Unconfirmed refund", false)), path + "?error=productCreditReversal");
  signIn(foreign.owner);
  await expectRedirect(reverseCustomerProductCredit(form()), path + "?error=productCreditReversal");
  signIn(data.manager);
  await expectRedirect(reverseCustomerProductCredit(form()), "/");
  signIn(data.owner);
  await Promise.all([
    expectRedirect(reverseCustomerProductCredit(form()), path + "?reversed=1"),
    expectRedirect(reverseCustomerProductCredit(form()), path + "?reversed=1"),
  ]);
  await expectRedirect(reverseCustomerProductCredit(form(randomUUID())), path + "?error=productCreditAlreadyReversed");
  await expectRedirect(reverseCustomerProductCredit(form(key, "Changed reason")), path + "?error=productCreditReversal");
  const reversal = await prisma.customerLedgerEntry.findFirstOrThrow({ where: { productCreditReversalOfId: settled.id } });
  expect(reversal.amount.toFixed(2)).toBe("12.50");
  expect(reversal.balanceAfter.toFixed(2)).toBe("50.00");
  expect((await prisma.customerLedgerEntry.findUniqueOrThrow({ where: { id: original.id } })).amount.toFixed(2)).toBe("-12.50");
  expect(await prisma.customerLedgerEntry.count({ where: { productCreditReversalOfId: settled.id } })).toBe(1);
  const movement = await prisma.cashMovement.findUniqueOrThrow({ where: { customerLedgerEntryId: reversal.id } });
  expect(movement.amount.toFixed(2)).toBe("-12.50");
  expect(movement.cashSessionId).toBe(session.id);
  const journals = await prisma.journalEntry.findMany({ where: { storeId: scope.storeId, sourceType: "CUSTOMER_PAYMENT", sourceId: reversal.id }, include: { lines: { include: { account: true } } } });
  expect(journals).toHaveLength(1);
  expect(journals[0].lines.map(line => [line.account.code, line.debit.toFixed(2), line.credit.toFixed(2)]).sort()).toEqual([["100", "0.00", "12.50"], ["120", "12.50", "0.00"]]);
  const restored = await prisma.productCreditLine.findUniqueOrThrow({ where: { id: line.id } });
  expect(restored.remainingQuantity.toFixed(3)).toBe("4.000");
  expect(restored.remainingOriginalAmount.toFixed(2)).toBe("50.00");
  expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } })).quantity.toFixed(3)).toBe("6.000");
  const entries = await prisma.customerLedgerEntry.findMany({ where: { storeId: scope.storeId, customerId: scope.customerId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const aged = allocateCustomerDebt(entries.map(entry => ({ ...entry, amount: entry.amount.toFixed(2) })), "50.00");
  expect(aged.invoices).toHaveLength(1);
  expect(aged.invoices[0].dueOn).toEqual(entries.find(entry => entry.type === "CREDIT_SALE")?.dueOn);
  expect(aged.invoices[0].remaining.toFixed(2)).toBe("50.00");
  expect(aged.undatedOpening.isZero()).toBe(true);
  const reconciliation = await prisma.$transaction(tx => getAccountingReconciliation(tx, scope.storeId));
  expect(reconciliation.cash.isZero()).toBe(true);
  expect(reconciliation.customers.difference.isZero()).toBe(true);
  expect(reconciliation.stock.difference.isZero()).toBe(true);
  expect(reconciliation.journalDifference.isZero()).toBe(true);
  expect(reconciliation.productCredit).toMatchObject({ invalidLines: 0, invalidCustomers: 0, invalidSettlements: 0 });
  await expectRedirect(submitCancellation(formData({ saleId: sale.saleId, returnVersion: "0", saleItemId: item.id, note: "Return after original cash reversal" })), /NEXT_REDIRECT:\/sales\/history\?reversed=/);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: scope.customerId } })).balance.isZero()).toBe(true);
  expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } })).quantity.toFixed(3)).toBe("10.000");

  const cardSale = await completeSale(randomUUID(), [{ productId: data.product.id, quantity: 1 }], "CREDIT", scope.customerId);
  if (!cardSale.success) throw new Error(cardSale.error);
  const cardItem = await prisma.saleItem.findFirstOrThrow({ where: { saleId: cardSale.saleId } });
  const cardLine = await prisma.productCreditLine.findUniqueOrThrow({ where: { saleItemId: cardItem.id } });
  const cardSelection = [{ id: cardLine.id, quantity: "1" }];
  const cardQuote = await prisma.$transaction(tx => previewProductCreditSettlement(tx, scope.storeId, scope.customerId, cardSelection));
  const card = await settleCustomerProductCredit(scope.customerId, cardSelection, "12.50", cardQuote.quoteFingerprint, "CARD", randomUUID());
  if (!card.ok) throw new Error(card.error);
  await expectRedirect(reverseCustomerProductCredit(formData({ customerId: scope.customerId, settlementId: card.id, idempotencyKey: randomUUID(), reason: "Card refund unsupported", refundConfirmed: "on" })), path + "?error=productCreditReversalUnsupported");
  expect(await prisma.customerLedgerEntry.count({ where: { productCreditReversalOfId: card.id } })).toBe(0);
});


it("PostgreSQL product-credit activation is release-gated, OWNER only, scoped, documented and zero-balance", async () => {
  const { enableCustomerProductCredit } = await import("@/app/(workspace)/customers/product-credit-activation-actions");
  const data = await createFixture();
  const foreign = await createFixture();
  const path = "/customers/" + data.customer.id;
  const previous = process.env.PRODUCT_CREDIT_ACTIVATION_ENABLED;
  const request = (reference = "SYNTHETIC-AGREEMENT", confirmed = true) => formData({
    customerId: data.customer.id, agreementReference: reference, ...(confirmed ? { agreementConfirmed: "on" } : {}),
  });
  const activationCount = () => prisma.auditEvent.count({ where: { storeId: data.store.id, action: "PRODUCT_CREDIT_ACTIVATED" } });
  try {
    process.env.PRODUCT_CREDIT_ACTIVATION_ENABLED = "0";
    signIn(data.owner);
    await expectRedirect(enableCustomerProductCredit(request()), path + "?error=productCreditActivationDisabled");
    // Release default is now open, but ACTIVE accounting and the agreement
    // remain mandatory before the customer can switch to product quantities.
    delete process.env.PRODUCT_CREDIT_ACTIVATION_ENABLED;
    await expectRedirect(enableCustomerProductCredit(request("", true)), path + "?error=productCreditActivationAgreement");
    await expectRedirect(enableCustomerProductCredit(request("TEST", false)), path + "?error=productCreditActivationAgreement");
    await expectRedirect(enableCustomerProductCredit(request()), path + "?error=productCreditActivationAccounting");
    await prisma.store.update({ where: { id: data.store.id }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
    await prisma.store.update({ where: { id: foreign.store.id }, data: { accountingStatus: "ACTIVE", accountingActivatedAt: new Date() } });
    signIn(foreign.owner);
    await expectRedirect(enableCustomerProductCredit(request()), path + "?error=productCreditActivation");
    signIn(data.manager);
    await expectRedirect(enableCustomerProductCredit(request()), "/");
    signIn(data.owner);
    await prisma.customer.update({ where: { id: data.customer.id }, data: { balance: "1.00" } });
    await expectRedirect(enableCustomerProductCredit(request()), path + "?error=productCreditActivationBalance");
    expect(await activationCount()).toBe(0);
    await prisma.customer.update({ where: { id: data.customer.id }, data: { balance: "0.00" } });
    await Promise.all([
      expectRedirect(enableCustomerProductCredit(request()), /NEXT_REDIRECT:.*(?:productCreditActivated=1|error=productCreditActivation)/),
      expectRedirect(enableCustomerProductCredit(request()), /NEXT_REDIRECT:.*(?:productCreditActivated=1|error=productCreditActivation)/),
    ]);
    const active = await prisma.customer.findUniqueOrThrow({ where: { id: data.customer.id } });
    expect(active.productCreditEnabled).toBe(true);
    expect(active.productCreditAgreementReference).toBe("SYNTHETIC-AGREEMENT");
    expect(active.productCreditAgreedAt).not.toBeNull();
    expect(active.balance.isZero()).toBe(true);
    expect(await activationCount()).toBe(1);
    expect(await prisma.productCreditLine.count({ where: { customerId: data.customer.id } })).toBe(0);
  } finally {
    if (previous === undefined) delete process.env.PRODUCT_CREDIT_ACTIVATION_ENABLED;
    else process.env.PRODUCT_CREDIT_ACTIVATION_ENABLED = previous;
  }
});

it("PostgreSQL card terminal settings stay tenant-scoped and manager-only", async () => {
  const local = await createFixture();
  const foreign = await createFixture();
  signIn(local.cashier);
  const input = formData({ label: "Ana kasa", provider: "Banka", model: "Model", enabled: "on", storeId: foreign.store.id });
  await expectRedirect(saveCardTerminal(input), "/");
  expect(await readCardTerminalConfiguration(local.store.id)).toBeNull();
  signIn(local.manager);
  await expectRedirect(saveCardTerminal(input), "/sales/payment-terminal?saved=1");
  expect(await readCardTerminalConfiguration(local.store.id))
    .toMatchObject({label:"Ana kasa", provider:"Banka", model:"Model", enabled:true});
  expect(await readCardTerminalConfiguration(foreign.store.id)).toBeNull();
  const disabled = formData({label:"Ana kasa", provider:"Banka", model:"Model"});
  await expectRedirect(saveCardTerminal(disabled), "/sales/payment-terminal?saved=1");
  expect(await readCardTerminalConfiguration(local.store.id)).toMatchObject({enabled:false});
  expect(await prisma.auditEvent.count({where:{storeId:local.store.id,action:"CARD_TERMINAL_CONFIGURATION_SAVED"}})).toBe(2);
});
