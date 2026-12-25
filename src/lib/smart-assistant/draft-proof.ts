import "server-only";

import { createDraftProofToken, verifyDraftProofToken } from "./draft-proof-core";

type Actor = { storeId: string; userId: string };
const signingKey = () => process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;

export function assistantDraftHref(actor: Actor, supplier: string, lines: { productId: string; quantity: string }[], now = Date.now()) {
  const serialized = JSON.stringify(lines);
  const token = createDraftProofToken(signingKey(), actor, supplier, serialized, now);
  if (!token) return "/purchases/orders?error=proof";
  return "/purchases/orders?" + new URLSearchParams({ supplier, assistantProof: token });
}

export function verifyDraftProof(value: unknown, actor: Actor, supplier: string, now = Date.now()) {
  return verifyDraftProofToken(signingKey(), value, actor, supplier, now);
}
