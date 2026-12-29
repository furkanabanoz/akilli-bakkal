"use server";

import { redirect } from "next/navigation";
import { signInPlatformAdmin } from "@/lib/saas/admin-auth";

export async function loginPlatformAction(form: FormData) {
  let authenticated = false;
  try {
    authenticated = await signInPlatformAdmin({ subject: form.get("subject"), password: form.get("password"), code: form.get("code") });
  } catch {
    // Do not distinguish a wrong password, TOTP, disabled account, throttling or internal errors.
    // Never log submitted credentials.
  }
  redirect(authenticated ? "/platform" : "/platform/login?error=1");
}
