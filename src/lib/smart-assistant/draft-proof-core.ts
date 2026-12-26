import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { readDraftPreview } from "./draft-preview";

type Actor = { storeId: string; userId: string };

const TTL = 30 * 60_000;
const mac = (payload: string, key: string) =>
  createHmac("sha256", key).update("smart-assistant-draft:v2:").update(payload).digest();

export function createDraftProofToken(
  key: string | undefined,
  actor: Actor,
  supplier: string,
  serialized: string,
  now = Date.now(),
): string | null {
  if (!key || Buffer.byteLength(key) < 32 ||
      !Number.isSafeInteger(now) || now < 0 ||
      !Number.isSafeInteger(now + TTL) ||
      !actor.storeId || !actor.userId || !supplier ||
      !readDraftPreview(serialized).length) return null;

  const body = Buffer.from(JSON.stringify({
    version: 2,
    proofId: randomUUID(),
    storeId: actor.storeId,
    userId: actor.userId,
    supplier,
    lines: serialized,
    issuedAt: now,
    expiresAt: now + TTL,
  })).toString("base64url");

  const token = `${body}.${mac(body, key).toString("base64url")}`;
  return token.length <= 3000 ? token : null;
}

export function verifyDraftProofToken(
  key: string | undefined,
  value: unknown,
  actor: Actor,
  supplier: string,
  now = Date.now(),
) {
  if (!key || Buffer.byteLength(key) < 32 ||
      !Number.isSafeInteger(now) || now < 0 ||
      typeof value !== "string" || value.length > 3000) return null;

  const pair = /^([a-zA-Z0-9_-]+)[.]([a-zA-Z0-9_-]{43})$/.exec(value);
  if (!pair) return null;

  const actual = Buffer.from(pair[2], "base64url");
  if (actual.length !== 32 ||
      actual.toString("base64url") !== pair[2] ||
      !timingSafeEqual(actual, mac(pair[1], key))) return null;

  try {
    const decoded = Buffer.from(pair[1], "base64url");
    if (decoded.toString("base64url") !== pair[1]) return null;
    const body = JSON.parse(decoded.toString("utf8"));

    if (body.version !== 2 ||
        typeof body.proofId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(body.proofId) ||
        body.storeId !== actor.storeId ||
        body.userId !== actor.userId ||
        body.supplier !== supplier ||
        !Number.isSafeInteger(body.issuedAt) ||
        !Number.isSafeInteger(body.expiresAt) ||
        body.issuedAt < 0 ||
        body.issuedAt > now + 60_000 ||
        body.expiresAt <= now ||
        body.expiresAt - body.issuedAt !== TTL) return null;

    const lines = readDraftPreview(body.lines);
    return lines.length ? {
      proofId: body.proofId as string,
      expiresAt: body.expiresAt as number,
      lines,
    } : null;
  } catch {
    return null;
  }
}
