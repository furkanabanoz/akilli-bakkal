import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import ImportForm from "./form";
import { prisma } from "@/lib/prisma";

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ category?: string | string[] }> }) {
  const { storeId } = await requireWorkspaceRole(["OWNER","MANAGER"], "/products/import");
  const categories = await prisma.category.findMany({
    where: { storeId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const query = await searchParams;
  const initialCategory = categories.find(c => c.id === query.category)?.id ?? "";
  return <main data-ui-page="products" className="mx-auto max-w-5xl space-y-4 p-5">
    <Link href="/products">← Ürünler</Link>
    <h1 className="text-xl font-semibold">Ürün aktarım merkezi</h1>
    <p>CSV, Excel, JSON veya kopyala-yapıştır. En fazla 20.000 ürün, 20 MB. Ürünler 100 satırlık gruplarla aktarılır. Barkodu metin olarak girin. Mevcut temel barkod ürün adı, satış fiyatı ve KDV’yi günceller. Yeni barkod sıfır stoklu adet ürünü oluşturur.</p>
    <ImportForm categories={categories} initialCategory={initialCategory} />
  </main>;
}
