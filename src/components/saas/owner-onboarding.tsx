import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle } from "lucide-react";
import { loadOwnerOnboarding, ownerOnboardingSteps } from "@/lib/saas/owner-onboarding";

export default async function OwnerOnboarding() {
  const data = await loadOwnerOnboarding();
  const steps = ownerOnboardingSteps(data);
  const completed = steps.filter(step => step.done).length;
  const next = steps.find(step => !step.done);
  const needsStock = data.productReady && !data.stockAvailable && !data.firstSaleRecorded;
  const nextAction = needsStock
    ? { href: "/products", action: "Stok miktarını kontrol et" }
    : next?.href && next.action ? { href: next.href, action: next.action } : null;
  return (
    <section aria-labelledby="owner-onboarding-title" data-testid="owner-onboarding" className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="owner-onboarding-title" className="text-lg font-semibold">İşletmenizi kullanıma hazırlayın</h2>
          <p className="mt-1 text-sm text-muted-foreground">Kayıtlarınıza göre temel kurulum adımları. Bu liste erişimi kısıtlamaz.</p>
        </div>
        <div className="w-32 shrink-0">
          <p data-testid="onboarding-progress" className="mb-1 text-right text-sm font-medium">{completed} / {steps.length} adım</p>
          <progress aria-label="Temel kurulum ilerlemesi" value={completed} max={steps.length} className="h-2 w-full accent-emerald-700" />
        </div>
      </header>
      {nextAction ? (
        <Link href={nextAction.href} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
          Sıradaki öneri: {nextAction.action} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      ) : (
        <p className="mt-4 text-sm font-medium text-emerald-800 dark:text-emerald-300">Temel kurulum adımları kayıtlara göre tamamlandı.</p>
      )}
      <ul className="mt-4 divide-y divide-border">
        {steps.map(step => (
          <li key={step.key} data-testid={`onboarding-${step.key}`} className="flex flex-wrap items-start justify-between gap-3 py-3">
            <div className="flex min-w-0 flex-1 gap-3">
              {step.done ? <CheckCircle2 size={19} className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" /> : <Circle size={19} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <div className="min-w-0">
                <p className="font-medium">{step.label}</p>
                <p className="mt-1 text-xs text-muted-foreground">{step.description}</p>
              </div>
            </div>
            <span className="shrink-0 rounded-full border px-2 py-1 text-xs font-medium">{step.done ? "Tamamlandı" : "Bekliyor"}</span>
          </li>
        ))}
      </ul>
      {data.productReady && !data.stockAvailable && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          Pozitif stoklu aktif ürün görünmüyor. Yeni satıştan önce <Link href="/products" className="font-semibold underline">ürün ve stok kayıtlarını</Link> kontrol edin.
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm">
        <div><p className="font-medium">Muhasebe durumu</p><p className="mt-1 text-xs text-muted-foreground">{data.accountingStatus === "ACTIVE" ? "Muhasebe etkin." : data.accountingStatus === "PREPARING" ? "Açılış hazırlığı devam ediyor." : "Mevcut eski çalışma modu."} Muhasebe kurulumu işletmenizin gerçek kayıtlarına göre değerlendirilir.</p></div>
        <Link href="/accounting" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 py-2 font-medium hover:bg-muted">Muhasebeyi incele</Link>
      </div>
    </section>
  );
}
