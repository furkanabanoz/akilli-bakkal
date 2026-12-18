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
    <Link href={`/products/${id}`} className="text-sm underline">Ürüne dön</Link>
    <h1 className="text-xl font-semibold">{product.name} — Koli / paket</h1>
    <p className="text-sm text-muted-foreground">Gerçek stok {product.unit} temel biriminde kalır. Tanım oluşturmak stok, kasa veya muhasebe hareketi yapmaz. Çarpan ve barkod geçmiş işlemler için sabittir; yanlış tanımı arşivleyip farklı ad/barkodla yenisini açın.</p>
    {search.error && <p role="alert" className="rounded border border-amber-500 p-3">{messages[search.error] || "Ambalaj kaydedilemedi; kayıtlar korunuyor."}</p>}
    {search.saved && <p role="status" className="text-sm">Ambalaj bilgisi kaydedildi.</p>}
    <form action={action} className="grid gap-3 rounded border p-3 sm:grid-cols-3">
      <label className="text-sm">Ambalaj adı<input name="name" required minLength={2} maxLength={60} placeholder="Koli (24'lü)" className="mt-1 w-full rounded border bg-background p-2" /></label>
      <label className="text-sm">1 ambalaj kaç {product.unit}?<input name="factor" required inputMode="decimal" placeholder="24" className="mt-1 w-full rounded border bg-background p-2" /></label>
      <label className="text-sm">Yeni ambalaj barkodu (isteğe bağlı)<input name="barcode" minLength={3} maxLength={100} className="mt-1 w-full rounded border bg-background p-2" /></label>
      <button name="action" value="create" disabled={!product.active} className="rounded bg-primary px-4 py-2 text-primary-foreground">Ambalaj tanımla</button>
    </form>
    <div className="divide-y rounded border">{product.packages.map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
      <div><p>{item.name}: 1 = {item.baseQuantity.toString()} {item.baseUnitSnapshot}</p><small className="text-muted-foreground">{item.barcode?.barcode || "Barkodsuz ambalaj tanımı"} · {item.active ? "Aktif" : "Arşiv"}</small></div>
      <form action={action}><input type="hidden" name="packageId" value={item.id} /><button name="action" value={item.active ? "archive" : "enable"} className="rounded border px-3 py-2 text-sm">{item.active ? "Arşivle" : "Etkinleştir"}</button></form>
    </div>)}{product.packages.length === 0 && <p className="p-3 text-sm">Henüz ambalaj tanımı yok.</p>}</div>
  </main>;
}
