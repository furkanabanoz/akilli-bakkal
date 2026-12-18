"use client";

import { signOut } from "next-auth/react";
import { LogOut } from "lucide-react";
import { lockPersonalSessions } from "@/lib/offline/lock-personnel";

export default function LogoutButton() {
  return (
    <button
      type="button"
      onClick={async () => {
        await lockPersonalSessions().catch(() => undefined);
        await signOut({ callbackUrl: "/login" });
      }}
      className="inline-flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-emerald-600"
    >
      <LogOut size={17} aria-hidden="true" />
      Çıkış yap
    </button>
  );
}
