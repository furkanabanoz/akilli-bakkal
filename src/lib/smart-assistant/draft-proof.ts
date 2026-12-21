import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { readDraftPreview } from "./draft-preview";

type Actor = { storeId: string; userId: string };
const signingKey = () => process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
const mac = (payload: string, key: string) => createHmac("sha256", key).update("smart-assistant-draft:v1:").update(payload).digest();

export function assistantDraftHref(actor: Actor, supplier: string, lines: { productId: string; quantity: string }[], now = Date.now()) {
  const serialized = JSON.stringify(lines);
  const query = new URLSearchParams({ supplier, lines: serialized });
  const key = signingKey();
  if (key && Buffer.byteLength(key) >= 32 && readDraftPreview(serialized).length) {
    const body = Buffer.from(JSON.stringify({ ...actor, supplier, lines: serialized, expiresAt: now + 30 * 60_000 })).toString("base64url");
    query.set("assistantProof", `${body}.${mac(body, key).toString("base64url")}`);
  }
  return "/purchases/orders?" + query;
}

export function verifyDraftProof(value: unknown, actor: Actor, supplier: string, now = Date.now()) {
  const key = signingKey();
  if (!key || Buffer.byteLength(key) < 32 || typeof value !== "string" || value.length > 3000) return null;
  const pair = /^([\w-]+)\.([\w-]{43})$/.exec(value);
  if (!pair) return null;
  const actual = Buffer.from(pair[2], "base64url");
  if (actual.length !== 32 || !timingSafeEqual(actual, mac(pair[1], key))) return null;
  try {
    const body = JSON.parse(Buffer.from(pair[1], "base64url").toString("utf8"));
    if (body.storeId !== actor.storeId || body.userId !== actor.userId || body.supplier !== supplier ||
        typeof body.expiresAt !== "number" || body.expiresAt <= now) return null;
    const lines = readDraftPreview(body.lines);
    return lines.length ? lines : null;
  } catch {
    return null;
  }
}
