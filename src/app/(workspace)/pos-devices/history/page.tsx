import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { openOfflineSale } from "@/lib/offline/server-authorization";
import { reviewOfflineReceipt } from "./actions";

const dates = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul",
});
const states: Record<string, string> = {
  RECEIVED: "Aktarım bekliyor", SYNCED: "Aktarıldı", REVIEW: "İnceleme gerekli", REJECTED: "Reddedildi · kayıt korundu",
};

export default async function OfflineHistoryPage({
  searchParams,
}: { searchParams: Promise<{ review?: string; before?: string }> }) {
  const actor = await requireRole(["OWNER", "MANAGER"]);
  const params = await searchParams;
  const before = params.before ? new Date(params.before) : null;
  const rows = await prisma.offlineReceipt.findMany({
    where: { storeId: actor.storeId, ...(params.review === "1" ? { state: "REVIEW" } : {}),
      ...(before && Number.isFinite(before.getTime()) ? { receivedAt: { lt: before } } : {}) },
    orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
    take: 50,
    include: { user: { select: { name: true } }, device: { select: { name: true } } },
  });
  const productIds = new Set<string>();
  const sales = rows.map((row) => {
    try {
      const sale = openOfflineSale(JSON.parse(row.envelope));
      for (const item of sale.request.payload.items) productIds.add(item.productId);
      return sale;
    } catch { return null; }
  });
  const products = await prisma.product.findMany({
    where: { storeId: actor.storeId, id: { in: [...productIds] } }, select: { id: true, name: true },
  });
  const names = new Map(products.map((product) => [product.id, product.name]));
  return (
    <main data-ui-page="admin" className="mx-auto max-w-5xl space-y-4 bg-background p-6 text-foreground">
      <h1 className="text-2xl font-semibold">Offline işlem geçmişi</h1>
      <nav className="flex gap-4">
        <Link href="/pos-devices/history">Tüm işlemler</Link>
        <Link href="/pos-devices/history?review=1">İnceleme gerekenler</Link>
        <Link href="/sales">Satış ekranı</Link>
      </nav>
      {!rows.length && <p>Bu kapsamda işlem yok.</p>}
      {rows.map((row, index) => (
        <section key={row.id} className="space-y-2 rounded-xl border p-4">
          <h2 className="font-semibold">{row.user.name} · {row.device.name}</h2>
          <p>{dates.format(row.createdAt)} · {states[row.state] ?? "Durum doğrulanamadı"}</p>
          <p className="break-all text-sm">İşlem: {row.id}{row.saleId ? ` · Satış: ${row.saleId}` : ""}</p>
          <ul>{sales[index]?.request.payload.items.map((item) => (
            <li key={item.productId}>{names.get(item.productId) ?? "Geçmiş ürün"} · {item.quantity}</li>
          ))}</ul>
          {row.reason && <p>İnceleme nedeni: {row.reason}</p>}
          {row.decisionNote && <p>Karar açıklaması: {row.decisionNote}</p>}
          {row.state === "REVIEW" && (
            <form action={reviewOfflineReceipt} className="flex flex-wrap gap-3">
              <input type="hidden" name="receiptId" value={row.id} />
              <label>Açıklama <input name="note" minLength={5} maxLength={500} required className="rounded border p-2" /></label>
              <button name="decision" value="RETRY" className="rounded border p-2">Kontrollerle yeniden dene</button>
              <button name="decision" value="REJECT" className="rounded border p-2">Reddet ve kaydı koru</button>
            </form>
          )}
        </section>
      ))}
      {rows.length === 50 && <Link href={`/pos-devices/history?review=${params.review === "1" ? "1" : "0"}&before=${encodeURIComponent(rows[49].receivedAt.toISOString())}`}>Önceki işlemler</Link>}
    </main>
  );
}
