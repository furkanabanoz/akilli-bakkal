import { getOfflineDb } from "./db";
import { decodeBytes, encodeBytes } from "./authorization-types";

export async function refreshPersonalAuthorization(deviceId: string) {
  const db = getOfflineDb();
  const binding = await db.deviceBindings.get(deviceId);
  if (!binding) throw new Error("OFFLINE_DEVICE_NOT_PAIRED");
  const timestamp = Date.now();
  const nonce = crypto.randomUUID();
  const message = JSON.stringify([deviceId, timestamp, nonce]);
  const signature = encodeBytes(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" },
    binding.privateKey, new TextEncoder().encode(message)));
  const response = await fetch("/api/offline/device-status", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceId, timestamp, nonce, signature }), signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("OFFLINE_DEVICE_STATUS_FAILED");
  const data = await response.json() as { status: string };
  const [payload, signed] = data.status.split(".");
  const profiles = await db.personalProfiles.where("deviceId").equals(deviceId).toArray();
  if (!profiles.length) return;
  const key = await crypto.subtle.importKey("jwk", profiles[0].verificationKey, "Ed25519", false, ["verify"]);
  if (!await crypto.subtle.verify("Ed25519", key, decodeBytes(signed), new TextEncoder().encode(payload))) {
    throw new Error("OFFLINE_INVALID_AUTHORIZATION");
  }
  const state = JSON.parse(new TextDecoder().decode(decodeBytes(payload))) as {
    purpose: string; deviceId: string; nonce: string; serverTime: number;
    revoked: string[]; deviceRevoked: boolean;
  };
  if (state.purpose !== "offline-status" || state.deviceId !== deviceId || state.nonce !== nonce ||
    !Array.isArray(state.revoked)) throw new Error("OFFLINE_INVALID_AUTHORIZATION");
  await db.transaction("rw", db.personalProfiles, async () => {
    for (const profile of profiles) {
      await db.personalProfiles.update(profile.id, {
        revoked: profile.revoked || state.deviceRevoked || state.revoked.includes(profile.id),
        lastObservedAt: Math.max(profile.lastObservedAt, state.serverTime),
      });
    }
  });
}

export async function syncSealedSales(deviceId: string) {
  const db = getOfflineDb();
  // Revocation refresh never deletes operations; even revoked devices may submit
  // signed evidence for review without receiving any other user's sale contents.
  await refreshPersonalAuthorization(deviceId);
  const operations = await db.sealedOperations.where("deviceId").equals(deviceId).toArray();
  for (const operation of operations) {
    const claimed = await db.transaction("rw", db.sealedOperations, async () => {
      const current = await db.sealedOperations.get(operation.id);
      if (!current || ["SYNCED", "REJECTED"].includes(current.status) ||
        current.leaseUntil > Date.now()) return null;
      const next = { ...current, status: "SYNCING" as const,
        attempts: current.attempts + 1, leaseUntil: Date.now() + 60_000 };
      await db.sealedOperations.put(next);
      return next;
    });
    if (!claimed) continue;
    try {
      const response = await fetch("/api/offline/sealed-sales", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify(claimed.sealed), signal: AbortSignal.timeout(30_000),
      });
      const data = await response.json() as { success?: boolean; saleId?: string; state?: string };
      await db.transaction("rw", db.sealedOperations, async () => {
        const current = await db.sealedOperations.get(claimed.id);
        if (current?.attempts !== claimed.attempts || current.status !== "SYNCING") return;
        if (response.ok && data.success === true && typeof data.saleId === "string") {
          await db.sealedOperations.update(current.id,
            { status: "SYNCED", saleId: data.saleId, leaseUntil: 0 });
        } else if (response.status === 409 || response.status === 400 || response.status === 403) {
          await db.sealedOperations.update(current.id, {
            status: data.state === "REJECTED" ? "REJECTED" : "REVIEW", leaseUntil: 0,
          });
        } else {
          await db.sealedOperations.update(current.id, { status: "PENDING", leaseUntil: 0 });
        }
      });
      if (response.status >= 500 || response.status === 429) break;
    } catch {
      await db.transaction("rw", db.sealedOperations, async () => {
        const current = await db.sealedOperations.get(claimed.id);
        if (current?.attempts === claimed.attempts && current.status === "SYNCING") {
          await db.sealedOperations.update(claimed.id, { status: "PENDING", leaseUntil: 0 });
        }
      });
      break;
    }
  }
}
