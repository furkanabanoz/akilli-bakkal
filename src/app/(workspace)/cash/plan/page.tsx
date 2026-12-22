import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { breakEven, monthWindow } from "@/lib/monthly-plan";
import { savePlan } from "./actions";

export default async function PlanPage({ searchParams }: {
  searchParams: Promise<{ month?: string; category?: string; error?: string; saved?: string }>
}) {
  const { storeId } = await requireWorkspaceRole(["OWNER","MANAGER"], "/cash/plan");
  const query = await searchParams;
  const month = typeof query.month === "string" && monthWindow(query.month) ? query.month
    : new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit" }).format(new Date());
  const { start, end, previous } = monthWindow(month)!;
  const categoryId = typeof query.category === "string" && query.category || undefined;
  const where = { storeId, createdAt: { gte: start, lt: end } };
  const [plan, categories, totals, history] = await Promise.all([
    prisma.monthlyPlan.findUnique({ where: { storeId_month: { storeId, month } } }),
    prisma.expenseCategory.findMany({ where: { storeId }, orderBy: { name: "asc" },
      include: { budgetLines: { where: { storeId, month: { in: [month, previous] } } } } }),
    prisma.expense.groupBy({ by: ["categoryId"], where, _sum: { amount: true } }),
    prisma.expense.findMany({ where: { ...where, categoryId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 101, include: { category: { select: { name: true } } } }),
  ]);
  const zero = new Prisma.Decimal(0);
  const lines = categories.flatMap(c => c.budgetLines.filter(b => b.month === month));
  const fixed = lines.reduce((s,b) => b.fixed ? s.plus(b.amount) : s, zero);
  const planned = lines.reduce((s,b) => s.plus(b.amount), zero);
  const actual = totals.reduce((s,t) => s.plus(t._sum.amount ?? 0), zero);
  const target = breakEven(fixed.toString(), plan?.contributionPct?.toString());
  const fields = "flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 text-sm";
  return <main data-ui-page="business" className="min-w-0 tabular-nums bg-background text-foreground [overflow-wrap:anywhere] [&_input]:max-w-full [&_select]:max-w-full [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-emerald-700 mx-auto max-w-5xl space-y-4 p-4 [&_input]:rounded [&_input]:border [&_input]:px-2 [&_select]:min-h-10 [&_select]:rounded-lg [&_select]:border [&_select]:px-2 [&_button]:rounded-lg [&_button]:bg-emerald-700 [&_button]:px-3 [&_button]:py-2.5 [&_button]:font-semibold [&_button]:text-white [&_input:not([type=checkbox])]:min-h-10 [&_label]:min-w-0">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
      <div>
        <Link href="/cash" className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:underline">← Kasa</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Aylık gider planı</h1>
      </div>
      <a href="#expense-history" className="inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium hover:bg-muted">Gider geçmişine git</a>
    </header>
    <form className={fields}>
      <label>Ay <input type="month" name="month" min="2020-01" max="2099-12" defaultValue={month} required /></label>
      <select aria-label="Geçmiş kategorisi" name="category" defaultValue={categoryId}>
        <option value="">Tüm giderler</option>
        {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select><button>Göster</button>
    </form>
    {query.error && <p role="alert">Kategori, tutar ve oranı kontrol edin.</p>}
    {query.saved && <p role="status">Plan kaydedildi. Ödeme yapılmadı.</p>}
    <dl aria-label={`${month} gider özeti`} className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2">
      <div className="bg-card p-4">
        <dt className="text-sm text-muted-foreground">Ay bütçesi</dt>
        <dd className="mt-1 text-2xl font-semibold">{lines.length ? planned.toFixed(2) + " TL" : "Tanımsız"}</dd>
      </div>
      <div className="bg-[#10382e] p-4 text-[#effbf4]">
        <dt className="text-sm text-[#c2e0d0]">Gerçekleşen gider</dt>
        <dd className="mt-1 text-2xl font-semibold">{actual.toFixed(2)} TL</dd>
      </div>
    </dl>
    {!!lines.length && actual.gt(planned) && <p role="alert" className="rounded-md bg-red-50 px-2 py-1 font-semibold text-red-800">Bütçe {actual.minus(planned).toFixed(2)} TL aşıldı.</p>}
    <form action={savePlan} aria-label="Satış hedefleri" className="grid items-end gap-3 rounded-xl border border-gray-200 bg-white p-3 text-sm sm:grid-cols-2 lg:grid-cols-4 [&_input]:mt-1 [&_input]:block [&_input]:w-full" key={month}>
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="mode" value="goals" />
      <label>Günlük satış hedefi (TL) <input inputMode="decimal" name="dailyGoal" defaultValue={plan?.dailyGoal?.toString()} /></label>
      <label>Aylık satış hedefi (TL) <input inputMode="decimal" name="monthlyGoal" defaultValue={plan?.monthlyGoal?.toString()} /></label>
      <label>Tahmini katkı payı (%) <input inputMode="decimal" name="contributionPct" defaultValue={plan?.contributionPct?.toString()} /></label>
      <button>Hedefleri kaydet</button>
    </form>
    <p>Planlanan sabit gider: {fixed.toFixed(2)} TL · {target ? "Tahmini aylık başabaş cirosu: " + target + " TL"
      : "Başabaş tahmini için sabit gider ve pozitif katkı payı girin."}</p>
    <p>Tekrarlanan kalemler sonraki ay taslak olarak gelir. Plan kaydı ödeme oluşturmaz.</p>
    {categories.filter(c => c.active).map(c => {
      const current = c.budgetLines.find(b => b.month === month);
      const draft = current ?? c.budgetLines.find(b => b.month === previous && b.recurring);
      const spent = totals.find(t => t.categoryId === c.id)?._sum.amount ?? zero;
      return <form key={month + c.id} aria-label={`${c.name} bütçesi`} action={savePlan} className={fields}>
        <input type="hidden" name="month" value={month} />
        <input type="hidden" name="mode" value="expense" />
        <input type="hidden" name="categoryId" value={c.id} />
        <strong>{c.name}</strong> <span className="font-medium">Gerçekleşen: {spent.toFixed(2)} TL</span>
        {current && spent.gt(current.amount) && <span role="alert" className="rounded-md bg-red-50 px-2 py-1 font-semibold text-red-800">Bütçe aşıldı</span>}
        {!current && draft && <span>Önceki aydan taslak</span>}
        <label>Bütçe (TL) <input inputMode="decimal" name="amount" required defaultValue={draft?.amount.toString()} /></label>
        <label><input name="fixed" type="checkbox" defaultChecked={draft?.fixed} /> Sabit (aksi halde değişken)</label>
        <label><input name="recurring" type="checkbox" defaultChecked={draft?.recurring} /> Tekrarla</label>
        <button>Bütçeyi kaydet</button>
      </form>;
    })}
    <section aria-labelledby="expense-history" className="overflow-hidden rounded-xl border border-border bg-card">
      <h2 id="expense-history" className="scroll-mt-24 border-b border-border px-4 py-3 font-semibold">Gider geçmişi {history.length > 100 && "· son 100 kayıt"}</h2>
      {history.length ? (
        <ul className="divide-y divide-border">
          {history.slice(0,100).map(e => (
            <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span className="font-medium">{e.category.name}</span>
              <span className="text-right font-semibold">{e.amount.toFixed(2)} TL</span>
              <time dateTime={e.createdAt.toISOString()} className="text-xs text-muted-foreground">{e.createdAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</time>
              {e.note && <p className="col-span-full text-muted-foreground">{e.note}</p>}
            </li>
          ))}
        </ul>
      ) : <p className="p-4 text-sm text-muted-foreground">Seçilen dönemde kayıt yok.</p>}
    </section>
  </main>;
}
