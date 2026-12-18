"use client";
import { useEffect, useState } from "react";
import Decimal from "decimal.js";
import type { OfflineCustomer } from "@/lib/offline/catalog-types";
import type { OfflineOperation } from "@/lib/offline/types";
import type { OfflineSalePayload } from "@/lib/offline/sale-types";

export default function PosCustomerDebt({ id, credit, offline, customers, operations, refreshKey }: {
  id: string; credit: string; offline: boolean; customers: OfflineCustomer[];
  operations: OfflineOperation[]; refreshKey: string;
}) {
  const [current, setCurrent] = useState<{ id: string; balance: string; creditLimit?: string | null } | null>(null);
  useEffect(() => {
    if (offline) return;
    const controller = new AbortController();
    void fetch(`/api/customers/search?id=${encodeURIComponent(id)}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const data = await response.json();
        const customer = data.customers?.find((item: { id: string }) => item.id === id);
        if (!controller.signal.aborted && typeof customer?.balance === "string") setCurrent(customer);
      }).catch(() => { if (!controller.signal.aborted) setCurrent(null); });
    return () => controller.abort();
  }, [id, offline, refreshKey]);
  const cached = customers.find((customer) => customer.id === id);
  const base = !offline && current?.id === id ? current.balance : cached?.balance;
  if (typeof base !== "string" || !/^-?\d+(\.\d{1,2})?$/.test(base)) return <p className="mt-1 text-xs text-amber-700">Müşteri bakiyesi henüz doğrulanamadı.</p>;
  let pending = new Decimal(0);
  let incomplete = false;
  for (const operation of operations) {
    if (operation.type !== "SALE" || (operation.status === "SYNCED" && (!offline || operation.catalogReconciledAt))) continue;
    const payload = operation.payload as OfflineSalePayload;
    if (payload?.customerId !== id) continue;
    if (payload.paymentMethod === "CREDIT") {
      const total = payload.financialSnapshot?.total;
      if (typeof total !== "string" || !/^\d+(\.\d{1,2})?$/.test(total)) incomplete = true;
      else pending = pending.add(total);
    }
  }
  const balance = new Decimal(base).add(pending);
  const limit = !offline && current?.id === id ? current.creditLimit : cached?.creditLimit;
  const money = (value: Decimal.Value) => new Decimal(value).toFixed(2) + " TL";
  return <div className="mt-2 space-y-1 rounded-lg bg-amber-50 p-2 text-xs text-amber-950 dark:bg-amber-950 dark:text-amber-100">
    <p>{offline || current?.id !== id ? "Tahmini borç (son senkronizasyon + bekleyen satışlar)" : "Mevcut borç"}: <strong>{money(balance)}</strong></p>
    <p>Yeni veresiye: {money(credit)} · Satış sonrası: <strong>{money(balance.add(credit))}</strong></p>
    {limit != null && /^\d{1,10}(\.\d{1,2})?$/.test(limit) && <>
      <p>Borç limiti: {money(limit)}</p>
      {balance.add(credit).gt(limit) && <p role="status">{offline ? "Tahmini limit aşımı; aktarımda güncel limit yeniden kontrol edilir." : "Satış sonrası borç müşteri limitini aşacak."}</p>}
    </>}
    {incomplete && <p>Bazı eski bekleyen kayıtlar hesaplanamadı; mutabakat gerekli.</p>}
  </div>;
}
