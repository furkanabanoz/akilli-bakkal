import Link from "next/link";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import type { choosePurchaseOptions } from "@/lib/smart-assistant/decision";
import type { estimatePurchasePlan } from "@/lib/smart-assistant/purchasing";
import { assistantDraftHref } from "@/lib/smart-assistant/draft-proof";
import { formatTL } from "@/lib/smart-assistant/money";
import signature from "./signature.module.css";

type Props = {
  options: ReturnType<typeof choosePurchaseOptions>;
  plan: Awaited<ReturnType<typeof estimatePurchasePlan>>;
  names: ReadonlyMap<string, string>;
  actor: { storeId: string; userId: string };
  catalogScope: boolean;
};

const money = (amount: { toFixed: (digits: number) => string } | null) =>
  amount === null ? "Hesaplanamadı" : formatTL(amount);

export default function PurchaseDecisions({ options, plan, names, actor, catalogScope }: Props) {
  return <section className="space-y-3 border-t pt-5" aria-labelledby="alternatives-heading">
    <h3 id="alternatives-heading" className={`${signature.editorial} text-2xl`}>Karşılaştırmalı satın alma planları</h3>
    <p className="text-sm text-muted-foreground">{catalogScope ? "Açık katalog grubundaki" : "Kritik stok listesindeki"} fiyatı doğrulanmış ihtiyaçlar karşılaştırılır. Sekiz kalemden büyük aramalarda sonuç yaklaşık optimizasyondur. KDV dahil sınırda vergisi bilinmeyen kalem alınmaz. Tutarlar tarihsel tahmindir, güncel teklif değildir.</p>
    <div className="grid items-start gap-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)]">
      {options.map((option, index) => {
        const selected = plan.lines.filter(line => option.ids.includes(line.productId));
        const suppliers = new Map<string, { name: string; lines: typeof selected }>();
        for (const line of selected) {
          if (!line.price) continue;
          const group = suppliers.get(line.price.supplierId) ?? { name: line.price.supplierName, lines: [] };
          group.lines.push(line);
          suppliers.set(line.price.supplierId, group);
        }
        return <article key={option.name} className={`min-w-0 space-y-3 rounded-md border border-t-2 p-4 text-sm [overflow-wrap:anywhere] ${index === 1 ? "border-t-primary bg-primary/[0.06]" : "bg-background/50"}`}>
          <h4 className="font-medium">{option.name}</h4>
          <p>{option.ids.length} kalem · {option.critical} stok riski yüksek</p>
          <dl className="space-y-1.5 border-y py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2"><dt className="text-xs text-muted-foreground">KDV hariç</dt><dd className="text-xl font-semibold tracking-tight tabular-nums">{money(option.net)}</dd></div>
            <div className="flex justify-between gap-2"><dt>KDV dahil</dt><dd className="tabular-nums">{money(option.gross)}</dd></div>
          </dl>
          {option.deferred.length > 0 && <p className="text-muted-foreground">Bekleyen: {option.deferred.map(id => names.get(id)).join(", ")}.</p>}
          {!suppliers.size && <p>Bu sınırlar içinde aktarılabilir kalem yok.</p>}
          {Array.from(suppliers, ([id, group]) => <details key={id} className="group rounded-xl border bg-card px-3">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-medium">{group.name} · {group.lines.length} kalem <ChevronDown className="size-4 shrink-0 group-open:rotate-180" aria-hidden="true" /></summary>
            <ul className="divide-y border-t">
              {group.lines.map(line => <li key={line.productId}>
                <p className="flex flex-wrap justify-between gap-x-2 pt-2 font-medium">{names.get(line.productId)} <span className="tabular-nums">{line.quantity} birim</span></p>
                <p className="text-muted-foreground">{line.price?.netUnitCost} TL/birim (KDV hariç)</p>
                <span className="block pb-2 text-xs text-muted-foreground">Kalem: {money(line.budgetCost)} hariç / {money(line.gross)} dahil · {line.price?.recordedAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</span>
              </li>)}
            </ul>
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: Math.ceil(group.lines.length / 8) }, (_, index) => {
                const batch = group.lines.slice(index * 8, (index + 1) * 8);
                return <Link key={batch[0].productId} className="my-2 inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3 font-medium text-primary-foreground" prefetch={false}
                  href={assistantDraftHref(actor, id, batch.map(({ productId, quantity }) => ({ productId, quantity })))}>
                  {group.lines.length > 8 ? `${index + 1}. taslak önizlemesi` : "Taslak önizlemesini aç"} <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>;
              })}
            </div>
          </details>)}
        </article>;
      })}
    </div>
  </section>;
}
