import Dexie, { type Table } from "dexie";
import {
  canReleasePendingPayment, paymentReceiptMatches, paymentStorageKey, validPendingPayment,
  type PaymentReceipt, type PaymentScope, type PendingPayment,
} from "./payment-recovery";
import { serializePendingPayment, type PaymentVerification } from "./payment-verification-contract";

export { serializePendingPayment } from "./payment-verification-contract";

// Separate database: the offline POS queue and its schema are not changed.
const DATABASE = "akilli-bakkal-financial-recovery";
const CHANNEL = "akilli-bakkal-financial-recovery-change";
type StoredCommand = { raw: string; digest: string; attempts: number };
type PendingGroup = { key: string; commands: StoredCommand[]; conflicted: boolean };
type Retirement = { key: string; digest: string };
type Envelope = { payment: PendingPayment; raw: string; digest: string };
export type SharedPaymentState = { pending: PendingPayment | null; conflictCount: number };
export type SharedPaymentReview = { state: SharedPaymentState; conflicts: PendingPayment[] };

class PaymentDatabase extends Dexie {
  pending!: Table<PendingGroup, string>;
  retired!: Table<Retirement, string>;
  constructor() {
    super(DATABASE);
    this.version(1).stores({ pending: "key", retired: "key" });
  }
}

function parsePayment(raw: string, scope: PaymentScope): PendingPayment {
  const value: unknown = JSON.parse(raw);
  if (!validPendingPayment(value, scope)) throw new Error("INVALID_PENDING_PAYMENT");
  return value;
}

async function envelope(payment: PendingPayment, scope: PaymentScope): Promise<Envelope> {
  if (!validPendingPayment(payment, scope)) throw new Error("INVALID_PENDING_PAYMENT");
  const raw = serializePendingPayment(payment);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  return { payment, raw, digest };
}

function retirementKey(key: string, payment: PendingPayment): string {
  return JSON.stringify([key, payment.idempotencyKey]);
}

const digestPattern = /^[0-9a-f]{64}$/;

function validateGroup(group: PendingGroup, scope: PaymentScope, key: string) {
  if (!group || group.key !== key || !Array.isArray(group.commands) || !group.commands.length ||
      typeof group.conflicted !== "boolean" || (!group.conflicted && group.commands.length !== 1)) {
    throw new Error("INVALID_SHARED_PAYMENT_GROUP");
  }
  for (const command of group.commands) {
    if (!command || typeof command.raw !== "string" || !digestPattern.test(command.digest) ||
        !Number.isSafeInteger(command.attempts) || command.attempts < 0 ||
        serializePendingPayment(parsePayment(command.raw, scope)) !== command.raw) {
      throw new Error("INVALID_SHARED_PAYMENT_COMMAND");
    }
  }
  return group;
}

function snapshot(group: PendingGroup | undefined, scope: PaymentScope): SharedPaymentState {
  if (!group) return { pending: null, conflictCount: 0 };
  if (group.conflicted) return { pending: null, conflictCount: group.commands.length };
  return { pending: parsePayment(group.commands[0].raw, scope), conflictCount: 0 };
}

function notify() {
  // Notification is only a hint. Every send/claim/retirement independently
  // checks the shared transaction; no payment data is broadcast.
  try {
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel(CHANNEL);
      channel.postMessage("changed");
      channel.close();
    }
  } catch { /* focus/reload and authoritative checks still work */ }
}

export function subscribeSharedPayments(callback: () => void): () => void {
  let channel: BroadcastChannel | undefined;
  try {
    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(CHANNEL);
      channel.onmessage = callback;
    }
  } catch { /* no broadcast support; focus event remains available */ }
  window.addEventListener("focus", callback);
  window.addEventListener("pageshow", callback);
  return () => {
    channel?.close();
    window.removeEventListener("focus", callback);
    window.removeEventListener("pageshow", callback);
  };
}

type WorkResult<T> = { group: PendingGroup | undefined; changed: boolean; value: T; clearShadowRaw?: string };

/**
 * Reconcile the tab's legacy/preserved shadow with the shared database under
 * one transaction. A distinct old command is never overwritten: both remain
 * durably blocked for manual review. Exact retired shadows are never revived.
 */
async function operate<T>(
  scope: PaymentScope,
  work: (db: PaymentDatabase, key: string, group: PendingGroup | undefined) => Promise<WorkResult<T>>,
): Promise<T> {
  const key = paymentStorageKey(scope);
  const originalShadow = sessionStorage.getItem(key);
  const legacy = originalShadow === null ? null : await envelope(parsePayment(originalShadow, scope), scope);
  const db = new PaymentDatabase();
  let outcome: { value: T; changed: boolean; clearShadow: boolean };
  try {
    outcome = await db.transaction("rw", db.pending, db.retired, async () => {
      const stored = await db.pending.get(key);
      let group = stored ? validateGroup(stored, scope, key) : undefined;
      let changed = false;
      let clearShadow = false;
      if (legacy) {
        const retired = await db.retired.get(retirementKey(key, legacy.payment));
        if (retired && (!digestPattern.test(retired.digest) || retired.key !== retirementKey(key, legacy.payment))) {
          throw new Error("INVALID_PAYMENT_RETIREMENT");
        }
        if (retired?.digest === legacy.digest) {
          if (group?.commands.some(command => command.raw === legacy.raw)) throw new Error("PAYMENT_RETIREMENT_CONFLICT");
          clearShadow = true;
        } else if (!group?.commands.some(command => command.raw === legacy.raw && command.digest === legacy.digest)) {
          const command: StoredCommand = { raw: legacy.raw, digest: legacy.digest, attempts: 1 };
          // A legacy shadow may already have been sent. Never regard it as
          // a fresh sole attempt. The same key with another payload is also a conflict.
          group = group
            ? { key, commands: [...group.commands, command], conflicted: true }
            : { key, commands: [command], conflicted: !!retired };
          await db.pending.put(group);
          changed = true;
        }
      }
      const result = await work(db, key, group);
      // Bind cleanup to the actual shadow captured by this transaction, not
      // an earlier async caller's observation of sessionStorage.
      return { value: result.value, changed: changed || result.changed, clearShadow: clearShadow ||
        (legacy !== null && result.clearShadowRaw === legacy.raw) };
    });
  } finally {
    db.close();
  }
  // All writes have committed. Never erase a shadow whose exact bytes changed
  // while we awaited IndexedDB. A different local pending command is preserved.
  if (sessionStorage.getItem(key) !== originalShadow) throw new Error("PAYMENT_SHADOW_CHANGED");
  if (outcome.clearShadow && originalShadow !== null) {
    sessionStorage.removeItem(key);
    if (sessionStorage.getItem(key) !== null) throw new Error("PAYMENT_SHADOW_REMOVE_FAILED");
  }
  if (outcome.changed) notify();
  return outcome.value;
}

export function readSharedPayment(scope: PaymentScope): Promise<SharedPaymentState> {
  return operate(scope, async (_db, _key, group) => ({
    group, changed: false, value: snapshot(group, scope),
  }));
}

/** One consistent snapshot for the conflict UI; no data from another scope. */
export function readSharedPaymentReview(scope: PaymentScope): Promise<SharedPaymentReview> {
  return operate(scope, async (_db, _key, group) => ({
    group, changed: false, value: {
      state: snapshot(group, scope),
      conflicts: group?.conflicted ? group.commands.map(command => parsePayment(command.raw, scope)) : [],
    },
  }));
}

/** A receipt for the same UUID but a different command is not proof. */
export function paymentVerificationMatches(
  verification: unknown, payment: PendingPayment, commandDigest: string,
): verification is PaymentVerification {
  if (!verification || typeof verification !== "object" || !digestPattern.test(commandDigest)) return false;
  const value = verification as Partial<PaymentVerification>;
  return value.commandDigest === commandDigest &&
    ["confirmed", "not-found", "mismatch", "unresolved"].includes(value.status ?? "") &&
    paymentReceiptMatches({ ...value, status: "confirmed" }, payment);
}

/**
 * Read-only server verification can release an EXACT committed conflict
 * command. Missing/mismatching records are not proof of absence, and a
 * previously conflicted group never becomes an ordinary sendable command.
 */
export async function retireVerifiedSharedPayment(
  scope: PaymentScope, payment: PendingPayment, verification: PaymentVerification,
): Promise<{ released: boolean; state: SharedPaymentState }> {
  const input = await envelope(payment, scope);
  if (!paymentVerificationMatches(verification, payment, input.digest)) {
    throw new Error("INVALID_PAYMENT_VERIFICATION");
  }
  return operate<{ released: boolean; state: SharedPaymentState }>(scope, async (db, key, group) => {
    const unchanged = { group, changed: false, value: { released: false, state: snapshot(group, scope) } };
    if (verification.status !== "confirmed" || !group?.conflicted) return unchanged;
    const index = group.commands.findIndex(command => command.raw === input.raw && command.digest === input.digest);
    if (index < 0) return unchanged;
    const retiredKey = retirementKey(key, payment);
    const prior = await db.retired.get(retiredKey);
    if (prior && (!digestPattern.test(prior.digest) || prior.key !== retiredKey)) throw new Error("INVALID_PAYMENT_RETIREMENT");
    // Another digest with this UUID is permanently protected: even a
    // semantically equivalent proof may not overwrite an earlier tombstone.
    if (prior) return unchanged;
    const commands = group.commands.filter((_command, commandIndex) => commandIndex !== index);
    const remaining = commands.length > 0 ? { key, commands, conflicted: true } : undefined;
    await db.retired.put({ key: retiredKey, digest: input.digest });
    if (remaining) await db.pending.put(remaining);
    else await db.pending.delete(key);
    return {
      group: remaining, changed: true, clearShadowRaw: input.raw,
      value: { released: true, state: snapshot(remaining, scope) },
    };
  });
}

export async function claimSharedPayment(
  scope: PaymentScope, payment: PendingPayment,
): Promise<{ claimed: boolean; state: SharedPaymentState }> {
  const input = await envelope(payment, scope);
  const result = await operate(scope, async (db, key, group) => {
    if (group) return { group, changed: false, value: { claimed: false, state: snapshot(group, scope) } };
    if (await db.retired.get(retirementKey(key, payment))) throw new Error("PAYMENT_KEY_ALREADY_RETIRED");
    const created: PendingGroup = { key, commands: [{ raw: input.raw, digest: input.digest, attempts: 0 }], conflicted: false };
    await db.pending.put(created);
    return { group: created, changed: true, value: { claimed: true, state: snapshot(created, scope) } };
  });
  if (result.claimed) {
    const key = paymentStorageKey(scope);
    // Compatibility shadow only; creation always requires the shared atomic
    // claim first. Do not send if the shadow cannot be persisted or differs.
    if (sessionStorage.getItem(key) !== null) throw new Error("PAYMENT_SHADOW_EXISTS");
    sessionStorage.setItem(key, input.raw);
    if (sessionStorage.getItem(key) !== input.raw) throw new Error("PAYMENT_SHADOW_NOT_PERSISTED");
  }
  return result;
}

export async function beginSharedPaymentAttempt(
  scope: PaymentScope, payment: PendingPayment,
): Promise<{ attempt: number | null; state: SharedPaymentState }> {
  const input = await envelope(payment, scope);
  return operate<{ attempt: number | null; state: SharedPaymentState }>(scope, async (db, key, group) => {
    const command = group?.commands[0];
    if (!group || group.conflicted || command?.raw !== input.raw || command.digest !== input.digest) {
      return { group, changed: false, value: { attempt: null, state: snapshot(group, scope) } };
    }
    if (await db.retired.get(retirementKey(key, payment))) throw new Error("PAYMENT_ALREADY_RETIRED");
    if (!Number.isSafeInteger(command.attempts + 1)) throw new Error("PAYMENT_ATTEMPT_LIMIT");
    command.attempts++;
    await db.pending.put(group);
    return { group, changed: false, value: { attempt: command.attempts, state: snapshot(group, scope) } };
  });
}

export function canRetireSharedPayment(receipt: PaymentReceipt, attempt: number, latestAttempt: number): boolean {
  if (!Number.isSafeInteger(attempt) || !Number.isSafeInteger(latestAttempt) ||
      attempt < 1 || latestAttempt < attempt) return false;
  return receipt.status === "confirmed" ||
    (latestAttempt === attempt && canReleasePendingPayment(receipt, attempt === 1));
}

export async function finishSharedPaymentAttempt(
  scope: PaymentScope, payment: PendingPayment, attempt: number, receipt: PaymentReceipt,
): Promise<{ released: boolean; state: SharedPaymentState }> {
  if (!paymentReceiptMatches(receipt, payment) || !Number.isSafeInteger(attempt) || attempt < 1) {
    throw new Error("UNCONFIRMED_PAYMENT");
  }
  const input = await envelope(payment, scope);
  return operate<{ released: boolean; state: SharedPaymentState }>(scope, async (db, key, group) => {
    const command = group?.commands[0];
    if (!group || group.conflicted || command?.raw !== input.raw || command.digest !== input.digest ||
        command.attempts < attempt) {
      return { group, changed: false, value: { released: false, state: snapshot(group, scope) } };
    }
    // Every request reserves a monotonically increasing attempt beforehand.
    // Nonterminal rejection can retire only the sole, first uninterrupted
    // attempt. A later reservation blocks that cleanup even if it has not sent.
    const canRetire = canRetireSharedPayment(receipt, attempt, command.attempts);
    if (!canRetire) {
      return { group, changed: false, value: { released: false, state: snapshot(group, scope) } };
    }
    const retiredKey = retirementKey(key, payment);
    const prior = await db.retired.get(retiredKey);
    if (prior && prior.digest !== input.digest) throw new Error("PAYMENT_RETIREMENT_CONFLICT");
    // Store only opaque scope/UUID key and a SHA-256 digest; retain tombstones
    // until origin storage is cleared because old tabs can outlive any TTL.
    // No amount, note or document text is retained in retired rows.
    await db.retired.put({ key: retiredKey, digest: input.digest });
    await db.pending.delete(key);
    return { group: undefined, changed: true, clearShadowRaw: input.raw, value: { released: true, state: snapshot(undefined, scope) } };
  });
}
