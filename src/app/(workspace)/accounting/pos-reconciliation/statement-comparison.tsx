"use client";

import { useState } from "react";
import { comparePosStatementNet } from "@/lib/accounting/pos-comparison";

function display(value: string) {
  const [whole, fraction = "00"] = value.split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + fraction + " TL";
}

export default function StatementComparison({ bookNet }: { bookNet: string }) {
  const [actual, setActual] = useState("");
  const difference = comparePosStatementNet(bookNet, actual);
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="text-lg font-semibold">Harici raporla karşılaştır</h2>
      <p className="text-sm text-muted-foreground">
        Aynı işlem tarihleri ve tüm cihazlar için banka/POS raporunun komisyon öncesi net kart işlem toplamını girin
        (tahsilatlar eksi iadeler). Bankaya geçiş gününü veya komisyon sonrası yatan tutarı kullanmayın.
      </p>
      <label className="block max-w-sm text-sm font-medium">
        Harici net işlem tutarı (TL)
        <input value={actual} onChange={event => setActual(event.target.value)}
          inputMode="decimal" maxLength={20} placeholder="Örn. 1250,50"
          className="mt-1 block min-h-11 w-full rounded-lg border bg-background px-3"
          aria-invalid={actual.trim() !== "" && difference === null} />
      </label>
      {actual.trim() !== "" && difference === null && <p role="alert" className="text-sm text-destructive">
        Binlik ayırıcı kullanmadan en fazla iki ondalık basamak girin.
      </p>}
      {difference !== null && <div role="status" className="rounded-lg border bg-muted/40 p-3">
        <p className="text-sm text-muted-foreground">Defter − harici rapor farkı</p>
        <p className="text-xl font-semibold tabular-nums">{display(difference)}</p>
        <p className="mt-1 text-sm">{difference === "0.00"
          ? "Girilen toplam defterdeki net işlem tutarıyla eşleşiyor. Tekil belge ve valör kontrolü yine gereklidir."
          : "Toplamlar farklı. Tarih aralığı, eksik kayıtlar, iadeler ve cihaz kapsamını kontrol edin."}</p>
      </div>}
      <p className="text-xs text-muted-foreground">Tutar yalnızca bu ekranda hesaplanır; sunucuya gönderilmez veya muhasebeye kaydedilmez.</p>
    </section>
  );
}
