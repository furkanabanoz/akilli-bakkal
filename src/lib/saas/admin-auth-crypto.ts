import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const PLATFORM_IDENTITY_ISSUER = "LOCAL_PLATFORM_V1";
export const PLATFORM_SESSION_SECONDS = 30 * 60;
const PASSWORD_N = 32768;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_STEP_SECONDS = 30;

export function normalizedAdminSubject(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const subject = raw.trim().toLowerCase();
  return subject.length >= 3 && subject.length <= 120 && /^[a-z0-9][a-z0-9._@+-]*[a-z0-9]$/.test(subject) ? subject : null;
}

export function validAdminPassword(password: unknown): password is string {
  return typeof password === "string" && password.length >= 16 && Buffer.byteLength(password, "utf8") <= 512;
}

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, { N: PASSWORD_N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashAdminPassword(password: string): Promise<string> {
  if (!validAdminPassword(password)) throw new Error("Platform password must be at least 16 characters, at most 512 UTF-8 bytes.");
  const salt = randomBytes(16);
  return `scrypt-v1:${salt.toString("hex")}:${(await derivePassword(password, salt)).toString("hex")}`;
}

// A dummy derivation prevents a fast missing-account branch from revealing identities.
const DUMMY_HASH = `scrypt-v1:${"00".repeat(16)}:${"00".repeat(32)}`;
export async function checkAdminPassword(password: unknown, encoded: string | null | undefined): Promise<boolean> {
  if (!validAdminPassword(password)) return false;
  const validFormat = typeof encoded === "string" && /^scrypt-v1:[0-9a-f]{32}:[0-9a-f]{64}$/.test(encoded);
  const [, salt, hash] = (validFormat ? encoded : DUMMY_HASH).split(":");
  const candidate = await derivePassword(password, Buffer.from(salt, "hex"));
  return timingSafeEqual(candidate, Buffer.from(hash, "hex")) && validFormat;
}

export function mfaKeyFromEnv(raw: string | undefined): Buffer | null {
  if (!raw || !/^[A-Za-z0-9+/]{43}=$/.test(raw)) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 && key.toString("base64") === raw ? key : null;
}

function decodeBase32(raw: string): Buffer {
  const normalized = raw.trim().toUpperCase().replace(/ /g, "");
  if (!/^[A-Z2-7]{32,64}$/.test(normalized)) throw new Error("Invalid TOTP secret format.");
  let bits = 0;
  let value = 0;
  const result: number[] = [];
  for (const character of normalized) {
    value = (value << 5) | BASE32.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      result.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  if (bits >= 5 || (bits && (value & ((1 << bits) - 1)))) throw new Error("Invalid TOTP secret padding.");
  return Buffer.from(result);
}

export function createTotpSecret(): string {
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let result = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) result += BASE32[(value << (5 - bits)) & 31];
  return result;
}

function aad(subject: string): Buffer {
  return Buffer.from(`${PLATFORM_IDENTITY_ISSUER}:${subject}`, "utf8");
}

export function encryptTotpSecret(secret: string, subject: string, key: Buffer): string {
  const decoded = decodeBase32(secret);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(aad(subject));
  const encrypted = Buffer.concat([cipher.update(decoded), cipher.final()]);
  return ["v1", nonce.toString("hex"), cipher.getAuthTag().toString("hex"), encrypted.toString("hex")].join(":");
}

export function decryptTotpSecret(ciphertext: string, subject: string, key: Buffer): Buffer {
  if (!/^v1:[0-9a-f]{24}:[0-9a-f]{32}:(?:[0-9a-f]{2}){20,40}$/.test(ciphertext)) throw new Error("Invalid encrypted TOTP secret.");
  const [, nonce, tag, encrypted] = ciphertext.split(":");
  const cipher = createDecipheriv("aes-256-gcm", key, Buffer.from(nonce, "hex"));
  cipher.setAAD(aad(subject));
  cipher.setAuthTag(Buffer.from(tag, "hex"));
  return Buffer.concat([cipher.update(Buffer.from(encrypted, "hex")), cipher.final()]);
}

function totpAtStep(secret: Buffer, step: bigint): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(step);
  const digest = createHmac("sha1", secret).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

// Accept a one-step clock drift, return the newest matching counter, and never accept a used counter.
export function verifiedTotpStep(secret: Buffer, code: unknown, now: Date, lastUsed: bigint | null): bigint | null {
  if (typeof code !== "string" || !/^\d{6}$/.test(code) || !Number.isFinite(now.getTime()) || now.getTime() < 30_000) return null;
  const current = BigInt(Math.floor(now.getTime() / (TOTP_STEP_SECONDS * 1000)));
  let match: bigint | null = null;
  for (const delta of [-1, 0, 1]) {
    const step = current + BigInt(delta);
    const same = timingSafeEqual(Buffer.from(totpAtStep(secret, step)), Buffer.from(code));
    if (same && (lastUsed === null || step > lastUsed)) match = step;
  }
  return match;
}

export function verifyProvisioningCode(secret: string, code: string, now: Date): bigint | null {
  return verifiedTotpStep(decodeBase32(secret), code, now, null);
}

export function newPlatformSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function platformSessionHash(token: unknown): string | null {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token)
    ? createHash("sha256").update(`platform-session:${token}`).digest("hex") : null;
}

export function platformOrigin(raw: string | undefined, production: boolean): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.origin !== raw || url.username || url.password) return null;
    if (url.protocol === "https:") return url.origin;
    if (!production && url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return url.origin;
    return null;
  } catch {
    return null;
  }
}
