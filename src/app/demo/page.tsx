import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Store } from "lucide-react";
import DemoWorkspace from "./demo-workspace";

export const metadata: Metadata = { title: "Misafir demo", description: "Akıllı Bakkal satış noktasını, örnek stok ve kasa hareketlerini hesap açmadan deneyin." };

export default function DemoPage() {
  return <div className="min-h-dvh bg-muted/30 text-foreground">
    <header className="border-b border-border bg-card">
      <nav aria-label="Demo gezinme" className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <Link href="/tanitim" className="inline-flex items-center gap-2 text-sm font-semibold"><Store size={23} className="text-brand-600" aria-hidden="true"/> Akıllı Bakkal</Link>
        <div className="flex flex-wrap items-center gap-3 text-sm"><Link href="/tanitim" className="inline-flex items-center gap-1.5 font-medium hover:underline"><ArrowLeft size={16} aria-hidden="true" /> Tanıtım</Link><Link href="/login" className="rounded-lg border border-border px-3 py-2 font-semibold hover:bg-muted">Giriş yap</Link><Link href="/register" className="rounded-lg bg-emerald-800 px-3 py-2 font-semibold text-white hover:bg-emerald-900">Hesap oluştur</Link></div>
      </nav>
    </header>
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-7 sm:px-6 sm:py-10">
      <div><p className="text-sm font-semibold text-brand-600">Misafir deneyimi</p><h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">Satış noktasını deneyin</h1><p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground">Örnek ürünleri sepete ekleyin, nakit veya kart simülasyonu ile satışı tamamlayın ve stoğun nasıl değiştiğini görün. Bu, gerçek ödeme almayan ve hesap açmayan basitleştirilmiş bir demodur. Veriler yalnızca bu sayfanın belleğinde tutulur; sayfa yenilendiğinde sıfırlanır.</p></div>
      <DemoWorkspace />
    </main>
  </div>;
}
