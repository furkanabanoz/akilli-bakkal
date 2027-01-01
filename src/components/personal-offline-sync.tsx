"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { getOfflineDb } from "@/lib/offline/db";
import { syncSealedSales } from "@/lib/offline/personal-sync";

export default function PersonalOfflineSync() {
  const pathname = usePathname();
  const platformOrPublic = pathname === "/platform" || pathname.startsWith("/platform/") || pathname === "/tanitim" || pathname === "/davet" || pathname === "/demo";
  useEffect(() => {
    if (platformOrPublic) return;
    let active = true;
    let running = false;
    async function synchronize() {
      if (!active || running || !navigator.onLine || !window.indexedDB) return;
      running = true;
      try {
        const bindings = await getOfflineDb().deviceBindings.toArray();
        for (const binding of bindings) {
          if (!active) break;
          await syncSealedSales(binding.id);
        }
      } catch {
        // Durable queues are unchanged. The offline screen displays pending state,
        // and the next connection/focus/interval retries without blocking online POS.
      } finally { running = false; }
    }
    void synchronize();
    window.addEventListener("online", synchronize);
    window.addEventListener("focus", synchronize);
    const timer = window.setInterval(synchronize, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("online", synchronize);
      window.removeEventListener("focus", synchronize);
    };
  }, [platformOrPublic]);
  return null;
}
