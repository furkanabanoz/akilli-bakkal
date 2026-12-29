"use client";

import { useFormStatus } from "react-dom";

export function PlatformLoginSubmit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className="min-h-12 mt-1 rounded-xl bg-emerald-400 px-5 font-semibold text-slate-950 hover:bg-emerald-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 disabled:cursor-wait disabled:opacity-70">
      {pending ? "Doğrulanıyor…" : "Güvenli giriş yap"}
    </button>
  );
}
