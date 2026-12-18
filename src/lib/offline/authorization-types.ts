import type { ScopedOfflineSaleRequest } from "./sale-types";

export interface OfflineGrant {
  id: string;
  storeId: string;
  deviceId: string;
  userId: string;
  userName: string;
  authVersion: number;
  issuedAt: number;
  expiresAt: number;
  signingKey: string;
}

export interface SignedOfflineSale {
  grant: string;
  createdAt: string;
  request: ScopedOfflineSaleRequest;
  signature: string;
}

export interface SealedOfflineSale {
  id: string;
  ephemeralKey: string;
  iv: string;
  ciphertext: string;
}

export function saleSigningMessage(
  sale: Pick<SignedOfflineSale, "grant" | "createdAt" | "request">,
) {
  return JSON.stringify([sale.grant, sale.createdAt, sale.request]);
}

export function encodeBytes(value: ArrayBuffer | Uint8Array): string {
  const bytes = new Uint8Array(value);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  }
  return btoa(binary)
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decodeBytes(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}
