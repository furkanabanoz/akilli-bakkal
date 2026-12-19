"use client";

import { useState } from "react";

export default function PrintButton() {
  const [width, setWidth] = useState("document");
  return (
    <>
      {width !== "document" && (
        <style>{`@media print {
          #sale-receipt { box-sizing: border-box; max-width: ${width === "58" ? 48 : 72}mm; margin-inline: auto; font-size: 10pt; }
          #sale-receipt section { padding-block: 2mm; }
          #sale-receipt section > div { break-inside: avoid; }
        }`}</style>
      )}
      <label className="flex items-center gap-2 text-sm print:hidden">
        Çıktı genişliği
        <select value={width} onChange={(event) => setWidth(event.target.value)} className="min-h-11 rounded-lg border px-2">
          <option value="document">Belge</option>
          <option value="58">58 mm termal</option>
          <option value="80">80 mm termal</option>
        </select>
      </label>
      <button type="button" onClick={() => window.print()}
        className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white print:hidden">
        Fişi yazdır
      </button>
    </>
  );
}
