import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { changePackageAction } from "./actions";

export const dynamic = "force-dynamic";
const messages: Record<string, string> = {
  PACKAGE_INVALID_INPUT: "Ambalaj adı 2–60 karakter olmalı; barkod 3–100 karakter ve boşluksuz olmalıdır.",
  PACKAGE_INVALID_FACTOR: "Temel miktar 0'dan büyük, en fazla 10000 ve 3 ondalıklı olmalı; adet ürünlerde tam sayı girin.",
  PACKAGE_NAME_CONFLICT: "Bu ambalaj adı farklı içerikle zaten kayıtlı. Eski tanımı değiştirmek yerine farklı adla yeni tanım oluşturun.",
  PACKAGE_BARCODE_CONFLICT: "Bu barkod zaten kayıtlı. Temel birim barkodunu koli barkoduna dönüştürmek yerine yeni barkod kullanın.",
  PACKAGE_BARCODE_LIMIT: "Ürün başına toplam barkod sınırı 20'dir.",
  PACKAGE_UNIT_CHANGED: "Ürünün temel birimi değişmiş; bu tanım yeniden etkinleştirilemez.",
};
export default async function ProductPackagesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const product = await prisma.product.findFirst({ where: { id, storeId: user.storeId }, include: { packages: { include: { barcode: true }, orderBy: { createdAt: "asc" } } } });
  if (!product) notFound();
  const action = changePackageAction.bind(null, id);
  return <main className="mx-auto max-w-4xl space-y-4 p-4">
    <header className="border-b border-border pb-4">
      <Link href={`/products/${id}`} className="inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline">← Ürüne dön</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Koli ve paket</h1>
      <p className="mt-1 break-words text-sm text-muted-foreground">{product.name} · Temel stok birimi: {product.unit}</p>
    </header>
    {search.error && <p role="alert" className="rounded border border-amber-500 p-3">{messages[search.error] || "Ambalaj kaydedilemedi; kayıtlar korunuyor."}</p>}
    {search.saved && <p role="status" className="text-sm">Ambalaj bilgisi kaydedildi.</p>}
    <form action={action} aria-labelledby="package-add-title" className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-3 [&_input]:min-h-11">
      <h2 id="package-add-title" className="font-semibold sm:col-span-3">Yeni ambalaj tanımı</h2>
      <p className="text-sm text-muted-foreground sm:col-span-3">Tanım eklemek stok veya finans hareketi oluşturmaz. Çarpan ve barkod geçmiş işlemler için sabittir; hatalı tanımı arşivleyip farklı ad ve barkodla yeniden açın.</p>
      <label className="text-sm">Ambalaj adı<input name="name" required minLength={2} maxLength={60} placeholder="Koli (24'lü)" className="mt-1 w-full rounded border bg-background p-2" /></label>
      <label className="text-sm">1 ambalaj kaç {product.unit}?<input name="factor" required inputMode="decimal" placeholder="24" className="mt-1 w-full rounded border bg-background p-2" /></label>
      <label className="text-sm">Yeni ambalaj barkodu (isteğe bağlı)<input name="barcode" minLength={3} maxLength={100} className="mt-1 w-full rounded border bg-background p-2" /></label>
      <button name="action" value="create" disabled={!product.active} className="min-h-11 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50">Ambalaj tanımla</button>
    </form>
    <section aria-labelledby="package-list-title" className="divide-y divide-border rounded-xl border border-border bg-card"><h2 id="package-list-title" className="px-4 py-3 font-semibold">Kayıtlı ambalajlar</h2>{product.packages.map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
      <div><p>{item.name}: 1 = {item.baseQuantity.toString()} {item.baseUnitSnapshot}</p><small className="text-muted-foreground">{item.barcode?.barcode || "Barkodsuz ambalaj tanımı"} · {item.active ? "Aktif" : "Arşiv"}</small></div>
      <form action={action}><input type="hidden" name="packageId" value={item.id} /><button name="action" value={item.active ? "archive" : "enable"} className="rounded border px-3 py-2 text-sm">{item.active ? "Arşivle" : "Etkinleştir"}</button></form>
    </div>)}{product.packages.length === 0 && <p className="p-4 text-sm text-muted-foreground">Henüz ambalaj tanımı yok.</p>}</section>
  </main>;
}
