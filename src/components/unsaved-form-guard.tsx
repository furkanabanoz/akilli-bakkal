"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

// Keep only references, never a copy of payment, account or password fields.
export default function UnsavedFormGuard() {
  const path = usePathname();
  useEffect(() => {
    if (path === "/sales") return; // POS owns its durable carts and exit warning.
    const changed = new Set<HTMLFormElement>();
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    function warn(event: BeforeUnloadEvent) {
      if (![...changed].some(form => form.isConnected)) return;
      event.preventDefault();
      event.returnValue = true;
    }
    function onEdit(event: Event) {
      const field = event.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement)) return;
      if (field.type === "search" || !field.form || field.form.method !== "post") return;
      changed.add(field.form);
      window.addEventListener("beforeunload", warn, options);
    }
    function clear(event: Event) {
      if (event.target instanceof HTMLFormElement) changed.delete(event.target);
      if (!changed.size) window.removeEventListener("beforeunload", warn, true);
    }
    function follow(event: MouseEvent) {
      if (!changed.size || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element && event.target.closest("a");
      if (!link || link.target || link.hasAttribute("download") || link.origin !== location.origin ||
          (link.pathname === location.pathname && link.search === location.search)) return;
      if (![...changed].some(form => form.isConnected)) return;
      if (!window.confirm("Kaydedilmemiş değişiklikler var. Kaydetmeden ayrılmak istiyor musunuz?")) {
        event.preventDefault();
        event.stopPropagation();
      } else {
        changed.clear();
      }
    }
    document.addEventListener("input", onEdit, options);
    document.addEventListener("change", onEdit, options);
    document.addEventListener("submit", clear, options);
    document.addEventListener("reset", clear, options);
    document.addEventListener("click", follow, options);
    return () => controller.abort();
  }, [path]);
  return null;
}
