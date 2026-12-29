"use client";

import { useActionState } from "react";
import { platformMutation, type PlatformActionResult } from "./actions";

const initial: PlatformActionResult = { status: "idle", message: "" };

export default function MutationForm({
  requestId, operation, label, children, danger = false, disabled = false,
}: {
  requestId: string; operation: string; label: string; children?: React.ReactNode; danger?: boolean; disabled?: boolean;
}) {
  const [result, action, pending] = useActionState(platformMutation, initial);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="operation" value={operation} />
      {children}
      <button disabled={pending || disabled} className={`w-full rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-offset-2 ${danger ? "bg-rose-700 hover:bg-rose-800" : "bg-emerald-800 hover:bg-emerald-900"}`}>
        {pending ? "Kaydediliyor…" : label}
      </button>
      {result.message && <p role={result.status === "error" ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-sm ${result.status === "error" ? "bg-rose-100 text-rose-900" : "bg-emerald-100 text-emerald-900"}`}>{result.message}</p>}
    </form>
  );
}
