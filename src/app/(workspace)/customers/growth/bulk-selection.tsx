"use client";

import type { MouseEvent } from "react";

export function BulkSelection() {
  function choose(event: MouseEvent<HTMLButtonElement>, checked: boolean) {
    const form = event.currentTarget.form;
    form?.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="customerId"]:not(:disabled)')
      .forEach(input => { input.checked = checked; });
  }
  return <div className="flex flex-wrap gap-2 text-sm">
    <button type="button" className="min-h-10 rounded-lg border border-border px-3 hover:bg-muted" onClick={event => choose(event, true)}>Sayfadaki uygun müşterileri seç</button>
    <button type="button" className="min-h-10 rounded-lg border border-border px-3 hover:bg-muted" onClick={event => choose(event, false)}>Seçimi temizle</button>
  </div>;
}
