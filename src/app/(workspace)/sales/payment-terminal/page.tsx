import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { readCardTerminalConfiguration } from "@/lib/card-terminal-store";
import { saveCardTerminal } from "./actions";
import HardwareSetup from "./hardware-setup";

export default async function PaymentTerminalPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const actor = await requireWorkspaceRole(["OWNER", "MANAGER"], "/sales/payment-terminal");
  const [configuration, query] = await Promise.all([
    readCardTerminalConfiguration(actor.storeId),
    searchParams,
  ]);
  return <main className="mx-auto max-w-5xl space-y-5 px-4 py-6">
    <Link className="text-sm font-semibold text-emerald-700 hover:underline" href="/sales">← Satış noktasına dön</Link>
    <header>
      <h1 className="text-2xl font-semibold">Cihaz ve ödeme kurulumu</h1>
      <p className="mt-1 text-sm text-muted-foreground">Harici banka POS, barkod okuyucu ve yazıcıları tek yerden hazırlayın.</p>
    </header>
    {query.saved && <p role="status" className="rounded-lg border border-emerald-500 p-3 text-sm">Cihaz ayarları kaydedildi.</p>}
    {query.error && <p role="alert" className="rounded-lg border border-red-500 p-3 text-sm">Cihaz adı, sağlayıcı ve model alanlarını kontrol edin.</p>}
    <form action={saveCardTerminal} className="space-y-4 rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Cihaz bilgileri</h2>
        <span className="rounded-full bg-muted px-3 py-1 text-xs">{configuration?.enabled ? "Manuel kullanım açık" : "Cihaz tanımsız / kapalı"}</span>
      </div>
      {([["label", "Cihaz adı", "Örn. Ana kasa"], ["provider", "Banka / ödeme sağlayıcısı", "Örn. Bankanız"], ["model", "Cihaz modeli", "Cihaz üzerindeki model adı"]] as const).map(([field, title, placeholder]) =>
        <label key={field} className="block text-sm font-medium">{title}
          <input required name={field} defaultValue={configuration?.[field] ?? ""} placeholder={placeholder} maxLength={80}
            className="mt-1 block min-h-11 w-full rounded-lg border bg-background px-3" />
        </label>
      )}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={configuration?.enabled ?? false} /> Cihazı satış noktasında göster</label>
      <button type="submit" className="min-h-11 rounded-lg bg-emerald-700 px-5 font-semibold text-white">Ayarları kaydet</button>
    </form>
    <section className="space-y-2 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Çalışma şekli</h2>
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>Banka POS cihazında gösterilen tutarı tahsil edin.</li>
        <li>Cihazın başarılı ödeme sonucunu ve tutarı kontrol edin.</li>
        <li>Satış noktasından harici cihazdaki başarılı tahsilatı kaydedin.</li>
      </ol>
      <p className="rounded-lg bg-muted p-3 text-sm"><strong>Otomatik bağlantı henüz desteklenmiyor.</strong> Sağlayıcının onaylı cihaz protokolü sağlandığında otomatik tahsilat ve gerçek bağlantı testi eklenebilir. Bu sayfaya kart numarası, PIN, parola veya API anahtarı girmeyin.</p>
    </section>
    <HardwareSetup />
  </main>;
}
