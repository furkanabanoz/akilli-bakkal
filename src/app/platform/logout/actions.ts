"use server";

import { redirect } from "next/navigation";
import { signOutPlatformAdmin } from "@/lib/saas/admin-auth";

export async function logoutPlatformAction() {
  await signOutPlatformAdmin();
  redirect("/platform/login");
}
