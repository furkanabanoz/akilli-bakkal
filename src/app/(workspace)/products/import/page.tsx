import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import ImportForm from "./form";

export default async function ImportPage() {
  await requireWorkspaceRole(["OWNER","MANAGER"], "/products/import");
  return <main className="mx-auto max-w-5xl space-y-4 p-5">
    <Link href="/products">← Ürünler</Link>
    <h1 className="text-xl font-semibold">Excel / CSV ürün aktarımı</h1>
    <p>En fazla 100 satır, 1 MB. Barkodu metin olarak girin. Mevcut temel barkod ürün adı, satış fiyatı ve KDV’yi günceller. Yeni barkod sıfır stoklu adet ürünü oluşturur.</p>
    <ImportForm />
  </main>;
}
