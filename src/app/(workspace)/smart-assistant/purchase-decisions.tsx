import Link from "next/link";
import type { choosePurchaseOptions } from "@/lib/smart-assistant/decision";
import type { estimatePurchasePlan } from "@/lib/smart-assistant/purchasing";
import { assistantDraftHref } from "@/lib/smart-assistant/draft-proof";

type Props = {
  options: ReturnType<typeof choosePurchaseOptions>;
  plan: Awaited<ReturnType<typeof estimatePurchasePlan>>;
  names: ReadonlyMap<string, string>;
  actor: { storeId: string; userId: string };
  catalogScope: boolean;
};

const money = (amount: { toFixed: (digits: number) => string } | null) =>
  amount === null ? "Hesaplanamadı" : amount.toFixed(2).replace(".", ",") + " TL";

export default function PurchaseDecisions({ options, plan, names, actor, catalogScope }: Props) {
  return <section className="space-y-2 border-t pt-3" aria-labelledby="alternatives-heading">
    <h3 id="alternatives-heading" className="font-semibold">Karşılaştırmalı satın alma planları</h3>
    <p className="text-sm text-muted-foreground">{catalogScope ? "Açık katalog grubundaki" : "İlk sekiz kritik üründeki"} fiyatı doğrulanmış tam ihtiyaç kalemleri karşılaştırılır. KDV dahil sınır kullanıldığında vergisi bilinmeyen kalem alınmaz. Tutarlar yukarı yuvarlanmış tarihsel tahminlerdir, güncel fiyat teklifi değildir.</p>
    <div className="grid gap-2 lg:grid-cols-3">
      {options.map((option, index) => {
        const selected = plan.lines.filter(line => option.ids.includes(line.productId));
        const suppliers = new Map<string, { name: string; lines: typeof selected }>();
        for (const line of selected) {
          if (!line.price) continue;
          const group = suppliers.get(line.price.supplierId) ?? { name: line.price.supplierName, lines: [] };
          group.lines.push(line);
          suppliers.set(line.price.supplierId, group);
        }
        return <article key={option.name} className={`space-y-2 rounded-xl border p-3 text-sm ${index === 1 ? "border-primary/40 bg-muted/40" : ""}`}>
          <h4 className="font-medium">{option.name}</h4>
          <p>{option.ids.length} kalem · {option.critical} stok riski yüksek</p>
          <dl>
            <div className="flex justify-between gap-2"><dt>KDV hariç</dt><dd className="font-semibold tabular-nums">{money(option.net)}</dd></div>
            <div className="flex justify-between gap-2"><dt>KDV dahil</dt><dd className="tabular-nums">{money(option.gross)}</dd></div>
          </dl>
          {option.deferred.length > 0 && <p className="text-muted-foreground">Bekleyen: {option.deferred.map(id => names.get(id)).join(", ")}.</p>}
          {!suppliers.size && <p>Bu sınırlar içinde aktarılabilir kalem yok.</p>}
          {Array.from(suppliers, ([id, group]) => <details key={id} className="rounded border p-2">
            <summary className="cursor-pointer font-medium">{group.name} · {group.lines.length} kalem</summary>
            <ul className="my-2 space-y-1">
              {group.lines.map(line => <li key={line.productId}>
                {names.get(line.productId)} · {line.quantity} temel birim · birim {line.price?.netUnitCost} TL (KDV hariç)
                <span className="block text-xs text-muted-foreground">Kalem: {money(line.budgetCost)} hariç / {money(line.gross)} dahil · {line.price?.recordedAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</span>
              </li>)}
            </ul>
            <Link className="font-medium underline" prefetch={false} href={assistantDraftHref(actor, id,
              group.lines.map(({ productId, quantity }) => ({ productId, quantity })))}>Taslak önizlemesini aç</Link>
          </details>)}
        </article>;
      })}
    </div>
  </section>;
}
