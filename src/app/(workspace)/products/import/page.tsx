import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import ImportForm from "./form";
import { prisma } from "@/lib/prisma";

export default async function ImportPage() {
  const { storeId } = await requireWorkspaceRole(["OWNER","MANAGER"], "/products/import");
  const categories = await prisma.category.findMany({
    where: { storeId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return <main className="mx-auto max-w-5xl space-y-4 p-5">
    <Link href="/products">← Ürünler</Link>
    <h1 className="text-xl font-semibold">Excel / CSV ürün aktarımı</h1>
    <p>En fazla 100 satır, 1 MB. Barkodu metin olarak girin. Mevcut temel barkod ürün adı, satış fiyatı ve KDV’yi günceller. Yeni barkod sıfır stoklu adet ürünü oluşturur.</p>
    <ImportForm categories={categories} />
  </main>;
}
