import { getOfflineDb } from "./db";
import { getScopeKey, belongsToScope } from "./scope";
import type { OfflineScope } from "./types";

export interface RecoverySession {
  id: string;
  epoch: string;
  scope?: OfflineScope;
  preparedAt?: string;
  blocked?: boolean;
}

const CHANNEL = "akilli-bakkal-pos-session";
export const SESSION_EVENT = "akilli-bakkal-pos-session-change";
function notify() {
  window.dispatchEvent(new Event(SESSION_EVENT));
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(CHANNEL); channel.postMessage("changed"); channel.close();
  }
  try { localStorage.setItem(CHANNEL, crypto.randomUUID()); } catch { /* IndexedDB remains authoritative locally. */ }
}

// Only called by the normal server-authenticated POS, never by the static bootstrap.
export async function activateVerifiedPosSession(scope: OfflineScope): Promise<string> {
  const db = getOfflineDb();
  let changed = false;
  const epoch = await db.transaction("rw", db.offlineSessionState, async () => {
    const previous = await db.offlineSessionState.get("auth");
    if (previous?.scope && !previous.blocked && belongsToScope(previous.scope, scope)) return previous.epoch;
    const epoch = crypto.randomUUID();
    await db.offlineSessionState.put({ id: "auth", epoch, scope, blocked: false });
    await db.offlineSessionState.delete("current");
    changed = true; return epoch;
  });
  if (changed) notify();
  return epoch;
}

export async function rememberPreparedPosSession(scope: OfflineScope, epoch: string) {
  const db = getOfflineDb();
  await db.transaction("rw", [db.offlineSessionState, db.cashSessions], async () => {
    const auth = await db.offlineSessionState.get("auth");
    if (!auth || auth.blocked || auth.epoch !== epoch || !auth.scope || !belongsToScope(auth.scope, scope)) return;
    const sessions = await db.cashSessions.where("[storeId+userId+deviceId]").equals(getScopeKey(scope)).count();
    if (!sessions) { await db.offlineSessionState.delete("current"); return; }
    await db.offlineSessionState.put({ id: "current", epoch, scope, preparedAt: new Date().toISOString() });
  });
}

export async function readPreparedPosSession(): Promise<RecoverySession | null> {
  const db = getOfflineDb();
  return db.transaction("r", db.offlineSessionState, async () => {
    const auth = await db.offlineSessionState.get("auth");
    const current = await db.offlineSessionState.get("current");
    return auth && !auth.blocked && current?.scope && auth.scope && current.epoch === auth.epoch &&
      belongsToScope(current.scope, auth.scope) ? current : null;
  });
}

export async function assertPreparedPosSession(scope: OfflineScope) {
  const session = await readPreparedPosSession();
  if (!session?.scope || !belongsToScope(session.scope, scope)) {
    throw new Error("Bu kullanıcının offline oturumu hazırlanmadı veya çıkış yapıldı. Kayıtlı sepetler ve satışlar korunuyor.");
  }
}

export async function isCurrentPosUser(storeId: string, userId: string) {
  const auth = await getOfflineDb().offlineSessionState.get("auth");
  return !auth || (!auth.blocked && auth.scope?.storeId === storeId && auth.scope.userId === userId);
}

export async function clearPreparedPosSession() {
  const db = getOfflineDb();
  await db.transaction("rw", db.offlineSessionState, async () => {
    await db.offlineSessionState.put({ id: "auth", epoch: crypto.randomUUID(), blocked: true });
    await db.offlineSessionState.delete("current");
  });
  notify();
}

export function subscribePosSession(callback: () => void) {
  const channel = "BroadcastChannel" in window ? new BroadcastChannel(CHANNEL) : null;
  if (channel) channel.onmessage = callback;
  const onStorage = (event: StorageEvent) => { if (event.key === CHANNEL) callback(); };
  window.addEventListener(SESSION_EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => { channel?.close(); window.removeEventListener(SESSION_EVENT, callback); window.removeEventListener("storage", onStorage); };
}

let assetsRequested = false;
export async function prepareRecoveryAssets(): Promise<boolean> {
  if (assetsRequested) return true;
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return false;
  try {
    await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    const ready = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, reject) => setTimeout(() => reject(Error("OFFLINE_WORKER_TIMEOUT")), 8000))]);
    const worker = ready.active;
    if (!worker) return false;
    const ok = await new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => { channel.port1.close(); resolve(false); }, 8000);
      channel.port1.onmessage = (event) => { clearTimeout(timer); channel.port1.close(); resolve(event.data?.ready === true); };
      worker.postMessage({ type: "PREPARE_OFFLINE_ASSETS" }, [channel.port2]);
    });
    assetsRequested = ok; return ok;
  } catch { return false; }
}
