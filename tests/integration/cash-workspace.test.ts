import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";

const authState = vi.hoisted(() => ({ session: undefined as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => authState.session) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string): never => { throw new Error(`NEXT_REDIRECT:${url}`); },
}));
vi.mock("@/app/(workspace)/cash/recoverable-cash-form", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/app/(workspace)/cash/close-form", () => ({
  default: () => null,
}));

import { prisma } from "@/lib/prisma";
import CashPage from "@/app/(workspace)/cash/page";

async function fixture(label: string) {
  const store = await prisma.store.create({ data: { name: `${label} ${randomUUID()}`, accountingStatus: "LEGACY" } });
  const owner = await prisma.user.create({ data: {
    storeId: store.id, name: `${label} owner`, email: `${randomUUID()}@cash.invalid`, passwordHash: "test-only", role: "OWNER",
  } });
  const cashier = await prisma.user.create({ data: {
    storeId: store.id, name: `${label} cashier`, email: `${randomUUID()}@cash.invalid`, passwordHash: "test-only", role: "CASHIER",
  } });
  const active = await prisma.cashSession.create({ data: { storeId: store.id, openedByUserId: owner.id, openingAmount: "100" } });
  const past = await prisma.cashSession.create({ data: {
    storeId: store.id, openedByUserId: cashier.id, closedByUserId: owner.id,
    openingAmount: "0", expectedAmount: "5", countedAmount: "5", difference: "0",
    openedAt: new Date("2026-11-01T10:00:00Z"), closedAt: new Date("2026-11-01T11:00:00Z"),
  } });
  return { store, owner, cashier, active, past };
}

const signIn = (user: { id: string; storeId: string; authVersion: number }) => {
  authState.session = { user: { id: user.id, storeId: user.storeId, authVersion: user.authVersion } };
};
const render = async (params: Record<string, string> = {}) => renderToStaticMarkup(await CashPage({ searchParams: Promise.resolve(params) }));
const currency = (amount: number) => amount.toLocaleString("tr-TR", { style: "currency", currency: "TRY" });

describe("PostgreSQL cash workspace summary and history", () => {
  afterAll(async () => { await prisma.$disconnect(); });

  it("keeps all-history filters store-scoped and the cash summary independent of pagination, card totals and filters", async () => {
    const own = await fixture("Local");
    const foreign = await fixture("Foreign");
    const category = await prisma.expenseCategory.create({ data: { storeId: own.store.id, name: "Elektrik" } });
    const expense = await prisma.expense.create({ data: {
      storeId: own.store.id, userId: own.owner.id, categoryId: category.id, amount: "20", method: "CASH", paymentChannel: "CASH", note: "Fatura notu",
    } });
    await prisma.cashMovement.createMany({ data: [
      { storeId: own.store.id, userId: own.owner.id, cashSessionId: own.active.id, type: "MANUAL_IN", method: "CASH", amount: "50", note: "Nakit ekleme", createdAt: new Date("2026-12-09T21:00:00Z") },
      { storeId: own.store.id, userId: own.owner.id, cashSessionId: own.active.id, type: "EXPENSE", method: "CASH", amount: "-20", expenseId: expense.id, note: "Fatura notu", createdAt: new Date("2026-12-10T20:59:59Z") },
      { storeId: own.store.id, userId: own.owner.id, cashSessionId: own.past.id, type: "MANUAL_IN", method: "CASH", amount: "5", note: "Eski vardiya", createdAt: new Date("2026-11-01T10:30:00Z") },
      { storeId: foreign.store.id, userId: foreign.owner.id, cashSessionId: foreign.active.id, type: "MANUAL_IN", method: "CASH", amount: "999", note: "FOREIGN-SECRET", createdAt: new Date("2026-12-10T12:00:00Z") },
      ...Array.from({ length: 26 }, (_, i) => ({
        storeId: own.store.id, userId: own.owner.id, cashSessionId: own.active.id, type: "SALE" as const, method: "CARD" as const,
        amount: "100", note: `Kart hareketi ${i}`, createdAt: new Date("2026-12-10T21:00:00Z"),
      })),
    ] });
    signIn(own.owner);
    const all = await render();
    expect(all).toContain(currency(130));
    expect(all).toContain(currency(50));
    expect(all).toContain(currency(20));
    expect(all).toContain("Sayfa 1 / 2");
    expect(all).not.toContain("FOREIGN-SECRET");
    expect(all).not.toContain(currency(999));

    // Istanbul midnight bounds: 21:00 UTC on preceding day inclusive, 21:00 UTC on chosen day exclusive.
    const dated = await render({ from: "2026-12-10", to: "2026-12-10" });
    expect(dated).toContain("Nakit ekleme");
    expect(dated).toContain("Fatura notu");
    expect(dated).not.toContain("Kart hareketi");
    expect(dated).not.toContain("Eski vardiya");
    expect(dated).toContain(currency(130));
    const searched = await render({ q: "Elektrik", type: "EXPENSE", method: "CASH", direction: "out", page: "999" });
    expect(searched).toContain("Fatura notu");
    expect(searched).toContain("Elektrik");
    expect(searched).toContain("Sayfa 1 / 1");
    expect(searched).not.toContain("Nakit ekleme");
    expect(searched).toContain(currency(130));

    const cardPage = await render({ q: "Kart hareketi", method: "CARD", page: "2" });
    expect(cardPage).toContain("Sayfa 2 / 2");
    expect(cardPage).toContain("q=Kart+hareketi&amp;method=CARD#cash-history");
    expect(cardPage).toContain(currency(130));
    expect(await render({ session: own.past.id })).toContain("Eski vardiya");
    expect(await render({ session: foreign.active.id })).toContain("Filtrelere uygun hareket bulunamadı.");
    expect(await render({ from: "2026-12-10", to: "2026-12-09" })).toContain("Tarih filtresi uygulanmadı.");
    expect(await render({ to: "9999-12-31" })).toContain(currency(130));

    signIn(own.cashier);
    const restricted = await render({ q: "Eski vardiya", session: own.past.id });
    expect(restricted).toContain("Filtrelere uygun hareket bulunamadı.");
    expect(restricted).not.toContain("Gider kategorilerini yönet");
    expect(restricted).not.toContain("Kapanan kasa oturumları");
    expect(restricted).not.toContain("Gideri kaydet");
    expect(await render({ q: "FOREIGN-SECRET" })).toContain("Filtrelere uygun hareket bulunamadı.");

    await prisma.cashSession.update({ where: { id: own.active.id }, data: { closedAt: new Date() } });
    const cashierClosed = await render({ q: "Eski vardiya" });
    expect(cashierClosed).toContain("Eski vardiya");
    expect(cashierClosed).toContain("Kasa kapalı");
    expect(await render({ q: "Nakit ekleme" })).toContain("Filtrelere uygun hareket bulunamadı.");
  });
});
