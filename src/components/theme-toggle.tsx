"use client";

import { Moon, Sun } from "lucide-react";

export default function ThemeToggle() {
  function toggleTheme() {
    const root = document.documentElement;
    const isDark = !root.classList.contains("dark");
    root.setAttribute("data-theme-switching", "");
    root.classList.toggle("dark", isDark);
    requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute("data-theme-switching")));
    window.localStorage.setItem(
      "akilli-bakkal-theme",
      isDark ? "dark" : "light",
    );
  }

  return (
    <button
      type="button"
      aria-label="Açık ve koyu tema arasında geçiş yap"
      title="Açık ve koyu tema arasında geçiş yap"
      onClick={toggleTheme}
      className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-gray-700 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10"
    >
      <Moon size={18} className="block dark:hidden" aria-hidden="true" />
      <Sun size={18} className="hidden dark:block" aria-hidden="true" />
    </button>
  );
}
