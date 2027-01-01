"use server";

import { redeemOwnerInvitation } from "@/lib/saas/owner-invitations";

export async function activateInvitation(token: string, email: string, password: string) {
  return redeemOwnerInvitation(token, email, password);
}
