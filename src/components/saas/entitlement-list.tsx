import { Check, Package, UsersRound } from "lucide-react";
import type { entitlementPresentation } from "@/lib/saas/customer-presentation";

export function EntitlementList({ items }: { items: ReturnType<typeof entitlementPresentation> }) {
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div className="min-w-0 rounded-lg bg-muted/60 p-3">
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><UsersRound size={15} aria-hidden="true" /> Kullanıcı</dt>
          <dd className="mt-1 break-words font-semibold">{items.users ?? "Belirtilmedi"}</dd>
        </div>
        <div className="min-w-0 rounded-lg bg-muted/60 p-3">
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><Package size={15} aria-hidden="true" /> Ürün</dt>
          <dd className="mt-1 break-words font-semibold">{items.products ?? "Belirtilmedi"}</dd>
        </div>
      </dl>
      {items.modules.length ? (
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {items.modules.map(module => <li key={module} className="flex items-start gap-2"><Check size={17} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" /><span>{module}</span></li>)}
        </ul>
      ) : <p className="text-sm text-muted-foreground">Paket modülleri belirtilmemiş.</p>}
    </div>
  );
}
