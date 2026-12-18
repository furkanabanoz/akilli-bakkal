import { getOfflineDb } from "./db";
import {
  decodeBytes, encodeBytes, saleSigningMessage,
  type OfflineGrant, type SealedOfflineSale, type SignedOfflineSale,
} from "./authorization-types";
import type { ScopedOfflineSaleRequest } from "./sale-types";

export interface PersonalProfile {
  id: string;
  storeId: string;
  userId: string;
  deviceId: string;
  userName: string;
  credentialId: string;
  prfSalt: string;
  pinSalt: string;
  iv: string;
  ciphertext: string;
  grant: string;
  verificationKey: JsonWebKey;
  encryptionKey: JsonWebKey;
  failures: number;
  blockedUntil: number;
  lastObservedAt: number;
  revoked: boolean;
  unlockAttempt?: string;
}

export interface SealedOperation {
  id: string;
  deviceId: string;
  profileId: string;
  sealed: SealedOfflineSale;
  status: "PENDING" | "SYNCING" | "SYNCED" | "REVIEW" | "REJECTED";
  attempts: number;
  leaseUntil: number;
  saleId: string | null;
  requestFingerprint?: string;
  personalHistory?: { iv: string; ciphertext: string };
}

export interface PersonalVault {
  privateKey: JsonWebKey;
  historyKey?: string;
  catalog: {
    products: { id: string; name: string; salePrice: string; vatRate: string; unit: string; quantity: string }[];
    customers: { id: string; name: string }[];
    cashSession: { id: string } | null;
  };
}

export async function verifyGrant(profile: PersonalProfile): Promise<OfflineGrant> {
  const [payload, signature] = profile.grant.split(".");
  const key = await crypto.subtle.importKey("jwk", profile.verificationKey, "Ed25519", false, ["verify"]);
  if (!await crypto.subtle.verify("Ed25519", key, decodeBytes(signature), new TextEncoder().encode(payload))) {
    throw new Error("OFFLINE_INVALID_AUTHORIZATION");
  }
  const grant = JSON.parse(new TextDecoder().decode(decodeBytes(payload))) as OfflineGrant;
  const now = Date.now();
  if (grant.id !== profile.id || grant.deviceId !== profile.deviceId ||
    grant.storeId !== profile.storeId || grant.userId !== profile.userId || profile.revoked ||
    !Number.isSafeInteger(grant.issuedAt) || !Number.isSafeInteger(grant.expiresAt) ||
    grant.expiresAt - grant.issuedAt > 8 * 60 * 60_000 || grant.expiresAt <= now ||
    grant.issuedAt > now + 60_000 || now + 60_000 < profile.lastObservedAt) {
    throw new Error("OFFLINE_AUTHORIZATION_EXPIRED");
  }
  return grant;
}

async function pinKey(pin: string, prf: Uint8Array<ArrayBuffer>, salt: string) {
  if (!/^\d{6,12}$/.test(pin)) throw new Error("OFFLINE_INVALID_PIN");
  const material = new Uint8Array(prf.length + pin.length);
  material.set(prf);
  material.set(new TextEncoder().encode(pin), prf.length);
  const imported = await crypto.subtle.importKey("raw", material, "PBKDF2", false, ["deriveKey"]);
  material.fill(0);
  return crypto.subtle.deriveKey({
    name: "PBKDF2", salt: decodeBytes(salt), iterations: 600_000, hash: "SHA-256",
  }, imported, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

function profileAAD(profile: Pick<PersonalProfile, "id" | "storeId" | "userId" | "deviceId" |
  "userName" | "credentialId" | "prfSalt" | "grant" | "verificationKey" | "encryptionKey">) {
  return new TextEncoder().encode(JSON.stringify([
    profile.id, profile.storeId, profile.userId, profile.deviceId, profile.userName,
    profile.credentialId, profile.prfSalt, profile.grant, profile.verificationKey, profile.encryptionKey,
  ]));
}

export async function savePersonalProfile(
  profile: Omit<PersonalProfile, "pinSalt" | "iv" | "ciphertext" | "failures" | "blockedUntil" | "lastObservedAt" | "revoked">,
  pin: string, prf: Uint8Array<ArrayBuffer>, vault: PersonalVault,
  expectedOperations?: string,
) {
  const pinSalt = encodeBytes(crypto.getRandomValues(new Uint8Array(32)));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await pinKey(pin, prf, pinSalt);
  const ciphertext = await crypto.subtle.encrypt({
    name: "AES-GCM", iv, additionalData: profileAAD(profile),
  }, key, new TextEncoder().encode(JSON.stringify({
    ...vault, historyKey: vault.historyKey ?? encodeBytes(crypto.getRandomValues(new Uint8Array(32))),
  })));
  const record: PersonalProfile = {
    ...profile, pinSalt, iv: encodeBytes(iv), ciphertext: encodeBytes(ciphertext),
    failures: 0, blockedUntil: 0, lastObservedAt: Date.now(), revoked: false,
  };
  const db = getOfflineDb();
  await db.transaction("rw", [db.personalProfiles, db.sealedOperations, db.personalReservations], async () => {
    if (expectedOperations !== undefined) {
      const operations = await db.sealedOperations.where("deviceId").equals(profile.deviceId).sortBy("id");
      if (operations.some((operation) => operation.status !== "SYNCED") ||
        JSON.stringify(operations.map((operation) => [operation.id, operation.attempts, operation.status])) !== expectedOperations) {
        throw new Error("OFFLINE_CATALOG_PENDING_OPERATIONS");
      }
      const reservations = await db.personalReservations.where("[storeId+deviceId]")
        .equals([profile.storeId, profile.deviceId]).toArray();
      if (reservations.length) {
        // A new server stock baseline invalidates older encrypted catalogs.
        // Other staff must refresh their own profile, never reuse the old baseline.
        await db.personalProfiles.where("deviceId").equals(profile.deviceId).modify({ revoked: true });
        await db.personalReservations.where("[storeId+deviceId]")
          .equals([profile.storeId, profile.deviceId]).delete();
      }
    }
    await db.personalProfiles.put(record);
  });
}

export async function unlockPersonalProfile(id: string, pin: string, prf: Uint8Array<ArrayBuffer>) {
  const db = getOfflineDb();
  const attempt = crypto.randomUUID();
  const profile = await db.transaction("rw", db.personalProfiles, async () => {
    const row = await db.personalProfiles.get(id);
    if (!row || row.revoked) throw new Error("OFFLINE_PROFILE_UNAVAILABLE");
    const now = Date.now();
    if (row.blockedUntil > now || row.failures >= 10 || row.lastObservedAt > now + 60_000) {
      throw new Error("OFFLINE_PIN_LOCKED");
    }
    // Reserve an attempt before expensive verification, also across tabs/restarts.
    await db.personalProfiles.update(id, {
      failures: row.failures + 1,
      blockedUntil: now + (row.failures >= 4 ? 15 * 60_000 : 1000),
      lastObservedAt: now,
      unlockAttempt: attempt,
    });
    return row;
  });
  const grant = await verifyGrant(profile);
  const key = await pinKey(pin, prf, profile.pinSalt);
  let plaintext;
  try {
    plaintext = await crypto.subtle.decrypt({
      name: "AES-GCM", iv: decodeBytes(profile.iv),
      additionalData: profileAAD(profile),
    }, key, decodeBytes(profile.ciphertext));
  } catch {
    throw new Error("OFFLINE_INVALID_PIN");
  }
  const vault = JSON.parse(new TextDecoder().decode(plaintext)) as PersonalVault;
  const signingKey = await crypto.subtle.importKey("jwk", vault.privateKey,
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey, challenge);
  const verificationKey = await crypto.subtle.importKey("jwk", JSON.parse(grant.signingKey),
    { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verificationKey, signature, challenge)) {
    throw new Error("OFFLINE_INVALID_AUTHORIZATION");
  }
  await db.transaction("rw", db.personalProfiles, async () => {
    const current = await db.personalProfiles.get(id);
    if (!current || current.revoked || current.unlockAttempt !== attempt || current.grant !== profile.grant) {
      throw new Error("OFFLINE_PROFILE_LOCKED");
    }
    await db.personalProfiles.update(id, { failures: 0, blockedUntil: 0, unlockAttempt: undefined });
  });
  return { profile, vault, signingKey };
}

export async function sealPersonalSale(
  profile: PersonalProfile, signingKey: CryptoKey, request: ScopedOfflineSaleRequest,
): Promise<SealedOfflineSale> {
  const fresh = await getOfflineDb().personalProfiles.get(profile.id);
  if (!fresh) throw new Error("OFFLINE_PROFILE_UNAVAILABLE");
  const grant = await verifyGrant(fresh);
  if (request.storeId !== grant.storeId || request.userId !== grant.userId ||
    request.deviceId !== grant.deviceId) throw new Error("OFFLINE_SCOPE_MISMATCH");
  const sale: SignedOfflineSale = {
    grant: fresh.grant, request, createdAt: new Date().toISOString(), signature: "",
  };
  sale.signature = encodeBytes(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" },
    signingKey, new TextEncoder().encode(saleSigningMessage(sale))));
  const ephemeral = await crypto.subtle.generateKey("X25519", true, ["deriveBits"]) as CryptoKeyPair;
  const serverKey = await crypto.subtle.importKey("jwk", fresh.encryptionKey, "X25519", false, []);
  const shared = await crypto.subtle.deriveBits({ name: "X25519", public: serverKey }, ephemeral.privateKey, 256);
  const material = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const encryptionKey = await crypto.subtle.deriveKey({
    name: "HKDF", hash: "SHA-256", salt: new Uint8Array(),
    info: new TextEncoder().encode("offline-sale-v1"),
  }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({
    name: "AES-GCM", iv, additionalData: new TextEncoder().encode(request.idempotencyKey),
  }, encryptionKey, new TextEncoder().encode(JSON.stringify(sale)));
  const publicKey = await crypto.subtle.exportKey("jwk", ephemeral.publicKey);
  return { id: request.idempotencyKey, ephemeralKey: publicKey.x!, iv: encodeBytes(iv),
    ciphertext: encodeBytes(ciphertext) };
}
