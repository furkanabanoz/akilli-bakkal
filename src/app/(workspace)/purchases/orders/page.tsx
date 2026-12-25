import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { changeProcurementStatus, createProcurementDraft } from "./actions";
import { redirect } from "next/navigation";
import { verifyDraftProof } from "@/lib/smart-assistant/draft-proof";
import { estimatePurchasePlan } from "@/lib/smart-assistant/purchasing";
import signature from "../../smart-assistant/signature.module.css";

const labels = {
  DRAFT: "Taslak", APPROVED: "Onaylandı", PARTIAL: "Kısmen teslim alındı", RECEIVED: "Tamamlandı", CANCELLED: "İptal edildi",
};

export default async function OrdersPage({ searchParams }: {
  searchParams: Promise<{ error?: string; saved?: string; product?: string; quantity?: string; page?: string; q?: string; supplier?: string; lines?: string; assistantProof?: string }>;
}) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/purchases/orders");
  const params = await searchParams;
  const page = typeof params.page === "string" && /^[1-9]\d{0,4}$/.test(params.page) ? Number(params.page) : 1;
  const q = typeof params.q === "string" ? params.q.trim().slice(0,100) : "";
  const href = (n: number) => "/purchases/orders?" + new URLSearchParams({ q, page: String(n) });
  const [suppliers, products, orders] = await Promise.all([
    prisma.supplier.findMany({ where: { storeId: user.storeId, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.product.findMany({ where: { storeId: user.storeId, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.procurementOrder.findMany({ where: { storeId: user.storeId, ...(q ? { OR: [
      { reference: { contains: q, mode: "insensitive" as const } },
      { supplier: { name: { contains: q, mode: "insensitive" as const } } },
    ] } : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 26, skip: (page - 1) * 25,
      include: { supplier: { select: { name: true } }, lines: { include: { product: { select: { name: true } } } },
        receipts: { select: { purchase: { select: { invoiceNumber: true, createdAt: true } } } } } }),
  ]);
  const supplierPreview = suppliers.find(supplier => supplier.id === params.supplier);
  const signedPreview = supplierPreview ? verifyDraftProof(params.assistantProof, { storeId: user.storeId, userId: user.id }, supplierPreview.id) : null;
  if ((params.assistantProof !== undefined || params.lines !== undefined) && !signedPreview) {
    redirect("/purchases/orders?error=proof");
  }
  const candidatePreview = signedPreview?.lines ?? [];
  const preview = candidatePreview.every(row => products.some(product => product.id === row.productId)) ? candidatePreview : [];
  if (signedPreview && !preview.length) redirect("/purchases/orders?error=proof");
  const estimate = preview.length ? await estimatePurchasePlan(user.storeId, preview, null, new Date()) : null;
  const pricedPreview = estimate?.lines.every(line => line.price?.supplierId === supplierPreview?.id && line.price !== null && line.fits && line.budgetCost !== null);
  return <main data-ui-page="business" className={`${preview.length ? signature.workspace : ""} mx-auto max-w-5xl space-y-3 bg-background p-3 text-sm text-foreground sm:p-4 [&_button]:min-h-10 [&_a]:inline-flex [&_a]:min-h-10 [&_a]:items-center [&_select]:min-h-10 [&_input]:min-h-10 [overflow-wrap:anywhere] [&_label]:min-w-0 [&_input]:min-w-0 [&_select]:w-full [&_select]:rounded-lg [&_select]:border [&_select]:p-2`}>
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
      <div>
        <Link href="/purchases" className="font-medium underline-offset-4 hover:underline">← Alış faturaları</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Satın alma siparişleri</h1>
      </div>
      <a href="#procurement-orders" className="rounded-lg border border-border px-3 font-medium hover:bg-muted">Sipariş kayıtlarına git</a>
    </header>
    {params.error && <p role="alert">{params.error === "proof" ? "Asistan imzası geçersiz veya süresi dolmuş. Yeni bir plan oluşturun." : params.error === "proof-or-duplicate" ? "Bu asistan imzası veya sipariş numarası daha önce kullanılmış." : params.error === "duplicate" ? "Bu sipariş numarası zaten kullanıldı." : "Sipariş bilgileri veya durumu geçersiz."}</p>}
    {params.saved && <p role="status">Sipariş kaydedildi.</p>}
    <form action={createProcurementDraft} className="grid gap-4 rounded-2xl border bg-card p-4 md:grid-cols-3 sm:p-6 [&_input]:w-full [&_input]:rounded-lg [&_input]:border [&_input]:bg-background [&_input]:p-2 [&_select]:bg-background">
      <header className={`${preview.length ? signature.hero : "border-b"} flex flex-wrap items-start justify-between gap-3 p-4 md:col-span-3`}>
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-current/25"><ClipboardCheck className="size-5" aria-hidden="true" /></span>
          <div><h2 className={`${signature.editorial} text-2xl`}>{preview.length ? "Satın alma taslağını incele" : "Yeni sipariş taslağı"}</h2>
          {preview.length > 0 && <p className={`${signature.heroMuted} mt-1`}>Asistan önizlemesi: miktarları ve tedarikçiyi doğrulayın. Henüz hiçbir kayıt oluşturulmadı.</p>}</div>
        </div>
        {estimate && <div className={signature.heroMuted}><p className="text-xs">İlk öneri · {preview.length} kalem · KDV hariç</p><p className="mt-1 text-xl font-semibold tabular-nums">{pricedPreview ? `${estimate.total.toFixed(2).replace(".", ",")} TL` : "Fiyat doğrulanamadı"}</p><p className="text-xs">Tarihsel tahmin; düzenlenen miktarları içermez.</p></div>}
      </header>
      <label>Sipariş numarası <input name="reference" required maxLength={100} className="rounded border p-1" /></label>
      {preview.length > 0 && signedPreview && <input type="hidden" name="assistantProof" value={params.assistantProof} />}
      <label>Tedarikçi <select name="supplierId" defaultValue={preview.length ? supplierPreview?.id : ""} required><option value="">Seçin</option>
        {suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
      </select></label>
      <label>Beklenen teslim tarihi <input name="expectedAt" type="date" /></label>
      {Array.from({ length: Math.max(5, preview.length) }, (_, index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(5rem,32%)] items-end gap-3 border-t pt-3 md:col-span-3">
        <label>Ürün {index + 1} <select name="productId" defaultValue={preview[index]?.productId ?? (index === 0 ? params.product : undefined)}>
          <option value="">Seçin</option>
          {products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
        </select></label>
        <label>Temel birim miktarı <span className="sr-only">Ürün {index + 1}</span> <input name="quantity" inputMode="decimal" defaultValue={preview[index]?.quantity ?? (index === 0 ? params.quantity : undefined)} /></label>
      </div>)}
      <footer className="flex flex-wrap items-center gap-3 border-t pt-4 md:col-span-3">
        <button className="rounded-xl bg-primary px-4 py-2.5 font-semibold text-primary-foreground">Taslak oluştur</button>
        {preview.length > 0 && <><p className="text-muted-foreground">Sipariş onayı ayrı bir adımdır.</p><Link className="underline underline-offset-4" href="/smart-assistant#inventory">Planlayıcıya dön</Link></>}
      </footer>
    </form>
    <h2 id="procurement-orders" className="scroll-mt-24 border-t border-border pt-4 text-lg font-semibold">Sipariş kayıtları</h2>
    <form role="search" aria-label="Sipariş kayıtlarını ara" className="flex flex-wrap gap-2 rounded-xl border border-border bg-card p-3">
      <input type="search" className="min-w-0 flex-1 rounded-lg border p-2" aria-label="Sipariş veya tedarikçi" name="q" defaultValue={q} placeholder="Sipariş veya tedarikçi" />
      <button className="rounded border px-3">Ara</button>
      {q && <Link href="/purchases/orders" className="underline">Temizle</Link>}
    </form>
    {!orders.length && <p>Bu sayfada sipariş yok.</p>}
    {orders.slice(0,25).map(order => {
      const lastReceipt = order.receipts.reduce((last, receipt) => Math.max(last, receipt.purchase.createdAt.getTime()), 0);
      const deliveredDays = order.status === "RECEIVED" && order.approvedAt && lastReceipt >= order.approvedAt.getTime()
        ? (lastReceipt - order.approvedAt.getTime()) / 86_400_000 : null;
      return <section key={order.id} className="space-y-2 rounded-xl border border-border bg-card p-4 [&_button]:min-h-10 [&_summary]:cursor-pointer">
      <header className="border-b border-border pb-2">
        <h3 className="flex flex-wrap items-center justify-between gap-2 font-semibold">
          <span>{order.reference} · {order.supplier.name}</span>{" "}
          <span className="rounded-md bg-muted px-2.5 py-1 text-xs font-medium">{labels[order.status]}</span>
        </h3>
      </header>
      {order.expectedAt && <p>Beklenen teslim: {order.expectedAt.toLocaleDateString("tr-TR", { timeZone: "UTC" })}</p>}
      <p className="text-xs font-medium text-gray-600">Teslim alınan / Sipariş edilen</p>
      <ul>{order.lines.map(line => <li key={line.productId}>
        {line.product.name}: {line.received.toString()} / {line.quantity.toString()}
      </li>)}</ul>
      {order.receipts.length > 0 && <details><summary className="cursor-pointer py-2 font-medium">{order.receipts.length} teslim faturası</summary>
        {order.receipts.map(({ purchase }, i) => <p key={i}>{purchase.invoiceNumber} · {purchase.createdAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</p>)}
      </details>}
      {deliveredDays !== null && <p>Onaydan son teslim kaydına: {deliveredDays.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} gün</p>}
      <div className="flex flex-wrap gap-3">
        {["APPROVED", "PARTIAL"].includes(order.status) && <Link className="rounded-lg bg-emerald-700 px-3 font-semibold text-white" href={`/purchases?order=${order.id}`}>Teslim al ve fatura kaydet</Link>}
        {["DRAFT", "APPROVED", "PARTIAL"].includes(order.status) && <form action={changeProcurementStatus} className="flex gap-3">
          <input type="hidden" name="orderId" value={order.id} />
          {order.status === "DRAFT" && <button name="command" value="approve" className="rounded-lg border px-3 font-semibold text-emerald-700">Onayla</button>}
          <button name="command" value="cancel" className="rounded-lg border border-red-200 px-3 font-medium text-red-700">Teslim alınmamış kısmı iptal et</button>
        </form>}
      </div>
      </section>;
    })}
    <nav className="flex gap-4" aria-label="Sipariş sayfaları">
      {page > 1 && <Link href={href(page-1)}>Önceki</Link>}
      <span>Sayfa {page}</span>
      {orders.length > 25 && <Link href={href(page+1)}>Sonraki</Link>}
    </nav>
  </main>;
}
