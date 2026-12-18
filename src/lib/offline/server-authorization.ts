import "server-only";

import {
  createHash, createPrivateKey, createPublicKey, sign, verify,
  diffieHellman, createDecipheriv, hkdfSync,
} from "node:crypto";
import type { OfflineGrant, SealedOfflineSale, SignedOfflineSale } from "./authorization-types";
import { saleSigningMessage } from "./authorization-types";

function privateKey(kind: "sign" | "seal") {
  const secret = process.env.OFFLINE_MASTER_SECRET ??
    (process.env.NODE_ENV !== "production" ? process.env.AUTH_SECRET : undefined);
  if (!secret || secret.length < 32) throw new Error("OFFLINE_SECRET_NOT_CONFIGURED");
  const seed = createHash("sha256").update("akilli-bakkal-offline:" + kind + ":" + secret).digest();
  const prefix = kind === "sign" ? "302e020100300506032b657004220420" : "302e020100300506032b656e04220420";
  return createPrivateKey({ key: Buffer.concat([Buffer.from(prefix, "hex"), seed]), format: "der", type: "pkcs8" });
}

export function offlineServerKeys() {
  return {
    verification: createPublicKey(privateKey("sign")).export({ format: "jwk" }),
    encryption: createPublicKey(privateKey("seal")).export({ format: "jwk" }),
  };
}

export function issueOfflineGrant(grant: OfflineGrant): string {
  return signAuthorizationValue(grant);
}

export function signAuthorizationValue(value: unknown): string {
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  const signature = sign(null, Buffer.from(payload), privateKey("sign")).toString("base64url");
  return payload + "." + signature;
}

export function verifyOfflineGrant(token: string): OfflineGrant {
  const grant = readAuthorizationValue(token) as OfflineGrant;
  if (!grant.id || !grant.userId || !grant.storeId || !grant.deviceId ||
    !Number.isSafeInteger(grant.issuedAt) || !Number.isSafeInteger(grant.expiresAt) ||
    grant.expiresAt <= grant.issuedAt || grant.expiresAt - grant.issuedAt > 8 * 60 * 60 * 1000) {
    throw new Error("INVALID_OFFLINE_GRANT");
  }
  return grant;
}

export function readAuthorizationValue(token: string): unknown {
  if (typeof token !== "string" || token.length > 10_000) throw new Error("INVALID_OFFLINE_GRANT");
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra ||
    !verify(null, Buffer.from(payload), createPublicKey(privateKey("sign")), Buffer.from(signature, "base64url"))) {
    throw new Error("INVALID_OFFLINE_GRANT");
  }
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}

export function openOfflineSale(sealed: SealedOfflineSale): SignedOfflineSale {
  if (!sealed || typeof sealed.ciphertext !== "string" || sealed.ciphertext.length > 200_000 ||
    typeof sealed.ephemeralKey !== "string" || sealed.ephemeralKey.length > 100 ||
    typeof sealed.iv !== "string" || sealed.iv.length > 30) throw new Error("INVALID_OFFLINE_ENVELOPE");
  const ephemeral = createPublicKey({
    key: { kty: "OKP", crv: "X25519", x: sealed.ephemeralKey }, format: "jwk",
  });
  const shared = diffieHellman({ privateKey: privateKey("seal"), publicKey: ephemeral });
  const key = Buffer.from(hkdfSync("sha256", shared, Buffer.alloc(0), Buffer.from("offline-sale-v1"), 32));
  const body = Buffer.from(sealed.ciphertext, "base64url");
  const iv = Buffer.from(sealed.iv, "base64url");
  if (iv.length !== 12 || body.length < 17) throw new Error("INVALID_OFFLINE_ENVELOPE");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(sealed.id));
  decipher.setAuthTag(body.subarray(-16));
  const plaintext = Buffer.concat([decipher.update(body.subarray(0, -16)), decipher.final()]);
  const sale = JSON.parse(plaintext.toString("utf8")) as SignedOfflineSale;
  if (sale.request?.idempotencyKey !== sealed.id) throw new Error("OFFLINE_SCOPE_MISMATCH");
  return sale;
}

export function verifySignedOfflineSale(sale: SignedOfflineSale): OfflineGrant {
  const grant = verifyOfflineGrant(sale.grant);
  const request = sale.request;
  const createdAt = Date.parse(sale.createdAt);
  if (!request || request.storeId !== grant.storeId || request.userId !== grant.userId ||
    request.deviceId !== grant.deviceId || !Number.isFinite(createdAt) ||
    createdAt < grant.issuedAt || createdAt >= grant.expiresAt ||
    createdAt > Date.now() + 60_000 || !["CASH", "CREDIT"].includes(request.payload?.paymentMethod) ||
    request.payload.paymentSplitsInput !== undefined) throw new Error("OFFLINE_SCOPE_MISMATCH");
  const key = createPublicKey({ key: JSON.parse(grant.signingKey), format: "jwk" });
  if (!verify("sha256", Buffer.from(saleSigningMessage(sale)),
    { key, dsaEncoding: "ieee-p1363" }, Buffer.from(sale.signature, "base64url"))) {
    throw new Error("INVALID_OFFLINE_SIGNATURE");
  }
  return grant;
}
