import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { paymentStorageKey, type PendingPayment, type TillBoundPaymentScope, type PaymentReceipt } from "../../src/lib/payment-recovery";
import type * as RecoveryApi from "../../src/lib/payment-recovery-store";
import { serializePendingPayment, type PaymentVerification } from "../../src/lib/payment-verification-contract";

// Exercises the actual IndexedDB implementation in two same-origin Chromium
// tabs, independently of the server. The mocked page is deliberately inert.
type Api = typeof RecoveryApi;
type BrowserCall = keyof Api;
async function invoke<K extends BrowserCall>(page: Page, method: K, ...args: Parameters<Api[K]>): Promise<Awaited<ReturnType<Api[K]>>> {
  return page.evaluate(async ({ method, args }) => {
    const api = (globalThis as unknown as { RecoveryTest: Api }).RecoveryTest;
    return Reflect.apply(api[method], undefined, args);
  }, { method, args }) as Promise<Awaited<ReturnType<Api[K]>>>;
}

function makePayment(scope: TillBoundPaymentScope, note = "Original", amount = "10.00"): PendingPayment {
  return { version: 2, scope, idempotencyKey: randomUUID(), amount, method: "CASH", note, documentId: "" };
}

// Synthetic verifier responses here exercise the client CAS; the separate
// shared-payment-ui test calls the actual server verification action.
function verification(payment: PendingPayment, status: PaymentVerification["status"] = "confirmed"): PaymentVerification {
  return {
    scope: payment.scope, idempotencyKey: payment.idempotencyKey, status,
    commandDigest: createHash("sha256").update(serializePendingPayment(payment)).digest("hex"),
  };
}

test("native Chromium IndexedDB arbitrates competing claims and protects stale shadows, attempts and legacy conflicts", async ({ page, context }) => {
  const bundled = await build({
    entryPoints: [resolve(process.cwd(), "src/lib/payment-recovery-store.ts")],
    bundle: true, write: false, platform: "browser", format: "iife", globalName: "RecoveryTest",
  });
  await context.route("**/__shared-payment-fixture", route => route.fulfill({
    status: 200, contentType: "text/html", body: "<!doctype html><title>Shared recovery isolated fixture</title>",
  }));
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await tab.goto("/__shared-payment-fixture");
    await tab.addScriptTag({ content: bundled.outputFiles[0].text });
  }
  const scope: TillBoundPaymentScope = {
    storeId: randomUUID(), userId: randomUUID(), operation: "CUSTOMER_PAYMENT", targetId: randomUUID(), cashSessionId: randomUUID(),
  };
  const first = makePayment(scope);
  const competing = makePayment(scope, "Competing");
  const [a, b] = await Promise.all([
    invoke(page, "claimSharedPayment", scope, first),
    invoke(other, "claimSharedPayment", scope, competing),
  ]);
  expect(Number(a.claimed) + Number(b.claimed)).toBe(1);
  const owner = a.claimed ? page : other;
  const reader = a.claimed ? other : page;
  const actual = a.claimed ? first : competing;
  expect(a.state.pending).toEqual(actual);
  expect(b.state.pending).toEqual(actual);
  const stuckShadow = await owner.evaluate(key => sessionStorage.getItem(key), paymentStorageKey(scope));
  expect(stuckShadow).not.toBeNull();

  const issued = await invoke(owner, "beginSharedPaymentAttempt", scope, actual);
  const retried = await invoke(reader, "beginSharedPaymentAttempt", scope, actual);
  expect(issued.attempt).toBe(1);
  expect(retried.attempt).toBe(2);
  // Another tab reserved the same command: the first ordinary rejection
  // cannot retire it and must not admit a new UUID.
  const rejected: PaymentReceipt = { scope, idempotencyKey: actual.idempotencyKey, status: "rejected", reason: "balance" };
  expect((await invoke(owner, "finishSharedPaymentAttempt", scope, actual, 1, rejected)).released).toBe(false);
  expect((await invoke(owner, "claimSharedPayment", scope, makePayment(scope))).claimed).toBe(false);

  const confirmed: PaymentReceipt = { scope, idempotencyKey: actual.idempotencyKey, status: "confirmed" };
  expect((await invoke(reader, "finishSharedPaymentAttempt", scope, actual, 2, confirmed)).released).toBe(true);
  // The original tab still holds a shadow. New claim and then old-tab
  // recovery must never resurrect the retired command or erase the new one.
  const next = makePayment(scope, "New command");
  expect((await invoke(reader, "claimSharedPayment", scope, next)).claimed).toBe(true);
  expect(await owner.evaluate(key => sessionStorage.getItem(key), paymentStorageKey(scope))).toBe(stuckShadow);
  expect((await invoke(owner, "readSharedPayment", scope)).pending).toEqual(next);
  expect(await owner.evaluate(key => sessionStorage.getItem(key), paymentStorageKey(scope))).toBeNull();
  expect((await invoke(owner, "beginSharedPaymentAttempt", scope, actual)).attempt).toBeNull();
  const staleCleanup = await invoke(owner, "finishSharedPaymentAttempt", scope, actual, 1, confirmed);
  expect(staleCleanup.released).toBe(false);
  expect(staleCleanup.state.pending).toEqual(next);

  // Two different old tab-local commands must survive migration without
  // replacing either or permitting a new write. V1 and v2 are both preserved.
  const otherScope: TillBoundPaymentScope = { ...scope, operation: "SUPPLIER_PAYMENT", targetId: randomUUID() };
  const { cashSessionId: _oldTill, ...legacyScope } = otherScope;
  expect(_oldTill).toBe(scope.cashSessionId);
  const legacy: PendingPayment = { ...makePayment(otherScope), version: 1, scope: legacyScope };
  const oldV2 = makePayment(otherScope);
  const oldKey = paymentStorageKey(otherScope);
  const inject = (tab: Page, payment: PendingPayment) => tab.evaluate(({ key, value }) => sessionStorage.setItem(key, value), { key: oldKey, value: JSON.stringify(payment) });
  await inject(owner, legacy);
  expect((await invoke(owner, "readSharedPayment", otherScope)).pending).toEqual(legacy);
  await inject(reader, oldV2);
  expect(await invoke(reader, "readSharedPayment", otherScope)).toEqual({ pending: null, conflictCount: 2 });
  expect(await invoke(owner, "readSharedPayment", otherScope)).toEqual({ pending: null, conflictCount: 2 });
  expect((await invoke(reader, "claimSharedPayment", otherScope, makePayment(otherScope))).claimed).toBe(false);
  expect((await invoke(owner, "beginSharedPaymentAttempt", otherScope, legacy)).attempt).toBeNull();
  expect((await invoke(reader, "beginSharedPaymentAttempt", otherScope, oldV2)).attempt).toBeNull();
  expect(await owner.evaluate(k => JSON.parse(sessionStorage.getItem(k)!), oldKey)).toEqual(legacy);
  expect(await reader.evaluate(k => JSON.parse(sessionStorage.getItem(k)!), oldKey)).toEqual(oldV2);
  // Removing the tab copies after import does not remove the shared conflict.
  for (const tab of [owner, reader]) await tab.evaluate(k => sessionStorage.removeItem(k), oldKey);
  expect(await invoke(owner, "readSharedPayment", otherScope)).toEqual({ pending: null, conflictCount: 2 });

  expect(await invoke(reader, "readSharedPaymentReview", otherScope)).toEqual({
    state: { pending: null, conflictCount: 2 }, conflicts: [legacy, oldV2],
  });
  const wrongActor = { ...otherScope, userId: randomUUID() };
  expect(await invoke(reader, "readSharedPaymentReview", wrongActor)).toEqual({
    state: { pending: null, conflictCount: 0 }, conflicts: [],
  });

  // Absence, mismatch or an unresolved response never releases a command.
  for (const status of ["not-found", "mismatch", "unresolved"] as const) {
    expect((await invoke(reader, "retireVerifiedSharedPayment", otherScope, legacy, verification(legacy, status))).released).toBe(false);
  }
  // Same UUID and scope but a different payload proof is rejected outright.
  await expect(invoke(reader, "retireVerifiedSharedPayment", otherScope, legacy, verification({ ...legacy, amount: "88.00" }))).rejects.toThrow("INVALID_PAYMENT_VERIFICATION");
  expect((await invoke(reader, "readSharedPayment", otherScope)).conflictCount).toBe(2);

  // Restore the legacy shadows and race two proof retirements. Exactly one
  // retire is accepted; the other legacy command remains blocked at count 1.
  await inject(owner, legacy);
  await inject(reader, oldV2);
  const verified = await Promise.all([
    invoke(owner, "retireVerifiedSharedPayment", otherScope, legacy, verification(legacy)),
    invoke(reader, "retireVerifiedSharedPayment", otherScope, legacy, verification(legacy)),
  ]);
  expect(verified.filter(result => result.released)).toHaveLength(1);
  expect(await invoke(owner, "readSharedPaymentReview", otherScope)).toEqual({
    state: { pending: null, conflictCount: 1 }, conflicts: [oldV2],
  });
  expect(await owner.evaluate(k => sessionStorage.getItem(k), oldKey)).toBeNull();
  expect(await reader.evaluate(k => JSON.parse(sessionStorage.getItem(k)!), oldKey)).toEqual(oldV2);
  expect((await invoke(owner, "claimSharedPayment", otherScope, makePayment(otherScope))).claimed).toBe(false);
  expect((await invoke(reader, "beginSharedPaymentAttempt", otherScope, oldV2)).attempt).toBeNull();
  const confirmedOld: PaymentReceipt = { scope: oldV2.scope, idempotencyKey: oldV2.idempotencyKey, status: "confirmed" };
  expect((await invoke(reader, "finishSharedPaymentAttempt", otherScope, oldV2, 1, confirmedOld)).released).toBe(false);

  expect((await invoke(reader, "retireVerifiedSharedPayment", otherScope, oldV2, verification(oldV2))).released).toBe(true);
  expect(await reader.evaluate(k => sessionStorage.getItem(k), oldKey)).toBeNull();
  expect(await invoke(owner, "readSharedPaymentReview", otherScope)).toEqual({ state: { pending: null, conflictCount: 0 }, conflicts: [] });
  const fresh = makePayment(otherScope, "After both verified");
  expect((await invoke(reader, "claimSharedPayment", otherScope, fresh)).claimed).toBe(true);
  await inject(owner, legacy); // suspended tab wakes with exact retired shadow
  expect((await invoke(owner, "retireVerifiedSharedPayment", otherScope, legacy, verification(legacy))).released).toBe(false);
  expect(await owner.evaluate(k => sessionStorage.getItem(k), oldKey)).toBeNull();
  expect((await invoke(owner, "readSharedPayment", otherScope)).pending).toEqual(fresh);
  // The proof API cannot retire even a confirmed ordinary pending command.
  expect((await invoke(owner, "retireVerifiedSharedPayment", otherScope, fresh, verification(fresh))).released).toBe(false);

  // A shadow with a retired UUID but differing payload is not the retired
  // command. Keep it as a conflict rather than silently discarding it.
  await owner.evaluate(({ key, value }) => sessionStorage.setItem(key, value), {
    key: paymentStorageKey(scope), value: JSON.stringify({ ...actual, amount: "99.00" }),
  });
  expect(await invoke(owner, "readSharedPayment", scope)).toEqual({ pending: null, conflictCount: 2 });
  expect((await invoke(reader, "beginSharedPaymentAttempt", scope, next)).attempt).toBeNull();
  const alteredRetired = { ...actual, amount: "99.00" };
  // Even a synthetic exact proof for a second payload under a retired UUID
  // may not replace its earlier tombstone nor clear the conflicting shadow.
  expect((await invoke(owner, "retireVerifiedSharedPayment", scope, alteredRetired, verification(alteredRetired))).released).toBe(false);
  expect(await owner.evaluate(k => JSON.parse(sessionStorage.getItem(k)!), paymentStorageKey(scope))).toEqual(alteredRetired);
  expect(await invoke(reader, "readSharedPaymentReview", scope)).toEqual({
    state: { pending: null, conflictCount: 2 }, conflicts: [next, alteredRetired],
  });
});
