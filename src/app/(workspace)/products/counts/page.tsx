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
  return <main className="mx-auto max-w-5xl space-y-4 p-4">
    <Link href="/products" className="text-sm underline">Ürünlere dön</Link>
    <h1 className="text-xl font-semibold">Stok sayımları</h1>
    <p className="text-sm text-muted-foreground">Taslak sayım stok, kasa, müşteri veya muhasebe hareketi oluşturmaz. Onay anında stok değişmişse yeniden sayım gerekir.</p>
    {params.error && <p role="alert" className="rounded border border-amber-500 p-3">{countMessages[params.error] || countMessages.COUNT_SAVE_FAILED}</p>}
    <form action={createCountAction} className="flex flex-wrap gap-2 rounded border p-3">
      <input name="title" aria-label="Sayım adı" placeholder="Sayım adı" required maxLength={120} className="rounded border bg-background p-2" />
      <select name="categoryId" aria-label="Kategori" className="rounded border bg-background p-2"><option value="">Tüm aktif ürünler</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
      <button className="rounded bg-primary px-4 py-2 text-primary-foreground">Taslak oluştur</button>
    </form>
    <div className="divide-y rounded border">{counts.length ? counts.map(count => <Link key={count.id} href={`/products/counts/${count.id}`} className="flex flex-wrap justify-between gap-2 p-3 hover:bg-muted">
      <span>{count.title} · {count._count.lines} ürün</span><span className="text-sm">{count.createdBy.name} · {count.createdAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })} · {{ DRAFT: "Taslak / bekleyen", APPROVED: "Onaylandı", CANCELLED: "İptal" }[count.status] || count.status}</span>
    </Link>) : <p className="p-3 text-sm">Henüz sayım yok.</p>}</div>
  </main>;
}
