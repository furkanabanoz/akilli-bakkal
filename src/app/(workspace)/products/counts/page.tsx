import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { createCountAction } from "./actions";
import { countMessages } from "./messages";

export const dynamic = "force-dynamic";

export default async function StockCountsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const [params, categories, counts] = await Promise.all([searchParams,
    prisma.category.findMany({ where: { storeId: user.storeId }, orderBy: { name: "asc" } }),
    prisma.stockCount.findMany({ where: { storeId: user.storeId }, orderBy: { createdAt: "desc" }, take: 100, include: { createdBy: { select: { name: true } }, _count: { select: { lines: true } } } }),
  ]);
  return <main data-ui-page="products" className="mx-auto max-w-5xl space-y-4 bg-background p-4 text-foreground">
    <header className="border-b border-border pb-4">
      <Link href="/products" className="inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline">← Ürünlere dön</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Stok sayımları</h1>
      <p className="mt-1 text-sm text-muted-foreground">Taslak hiçbir stok veya finans hareketi oluşturmaz. Stok değişirse onaydan önce yeniden sayın.</p>
    </header>
    {params.error && <p role="alert" className="rounded border border-amber-500 p-3">{countMessages[params.error] || countMessages.COUNT_SAVE_FAILED}</p>}
    <form action={createCountAction} className="grid items-end gap-3 rounded-xl border bg-card p-4 shadow-sm lg:grid-cols-[1fr_1fr_auto]">
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Sayım adı<input name="title" placeholder="Örn. Raf sayımı" required maxLength={120} className="min-h-11 min-w-0 w-full rounded-lg border bg-background font-normal p-2" /></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Kategori<select name="categoryId" className="min-h-11 min-w-0 w-full rounded-lg border bg-background font-normal p-2"><option value="">Tüm aktif ürünler</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
      <button className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Taslak oluştur</button>
    </form>
    <section aria-labelledby="stock-count-list" className="overflow-hidden rounded-xl border border-border bg-card">
      <h2 id="stock-count-list" className="border-b border-border px-4 py-3 font-semibold">Son sayımlar</h2>
      {counts.length ? <ul className="divide-y divide-border">{counts.map(count => (
        <li key={count.id}>
          <Link href={`/products/counts/${count.id}`} className="grid gap-1 px-4 py-3 hover:bg-muted sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <span className="min-w-0 break-words">
              <span className="block font-medium">{count.title}</span>
              <span className="text-xs text-muted-foreground">{count._count.lines} ürün · {count.createdBy.name} · {count.createdAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</span>
            </span>
            <span className="w-fit rounded-md bg-muted px-2 py-1 text-xs font-medium">{{ DRAFT: "Taslak / bekleyen", APPROVED: "Onaylandı", CANCELLED: "İptal" }[count.status] || count.status}</span>
          </Link>
        </li>
      ))}</ul> : <p className="p-4 text-sm text-muted-foreground">Henüz sayım yok. Yukarıdaki formdan bir taslak oluşturabilirsiniz.</p>}
    </section>
  </main>;
}
