import type { completeSale } from "@/app/(workspace)/sales/actions";
import { getOfflineDb } from "./db";

export type OnlineCheckoutArgs = Parameters<typeof completeSale>;
type CheckoutScope = [storeId: string, userId: string];

export interface OnlineCheckout {
  storeId: string;
  userId: string;
  args: OnlineCheckoutArgs;
  owner: string | null;
  leaseUntil: number;
}

const LEASE_MS = 60_000;

export function readOnlineCheckout(scope: CheckoutScope) {
  return getOfflineDb().onlineCheckouts.get(scope);
}

export async function claimOnlineCheckout(
  scope: CheckoutScope,
  args: OnlineCheckoutArgs,
  owner: string,
) {
  const db = getOfflineDb();
  return db.transaction("rw", db.onlineCheckouts, async () => {
    const previous = await db.onlineCheckouts.get(scope);
    if (previous && (previous.args[0] !== args[0] || previous.leaseUntil > Date.now())) {
      return null;
    }

    const checkout: OnlineCheckout = {
      storeId: scope[0],
      userId: scope[1],
      args: previous?.args ?? args,
      owner,
      leaseUntil: Date.now() + LEASE_MS,
    };
    await db.onlineCheckouts.put(checkout);
    return checkout.args;
  });
}

export async function updateOnlineCheckout(
  scope: CheckoutScope,
  owner: string,
  action: "renew" | "release" | "finish",
) {
  const db = getOfflineDb();
  await db.transaction("rw", db.onlineCheckouts, async () => {
    const current = await db.onlineCheckouts.get(scope);
    if (current?.owner !== owner) return;

    if (action === "finish") {
      await db.onlineCheckouts.delete(scope);
      return;
    }

    await db.onlineCheckouts.update(scope, action === "renew"
      ? { leaseUntil: Date.now() + LEASE_MS }
      : { owner: null, leaseUntil: 0 });
  });
}
