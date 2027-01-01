import Link from "next/link";
import { loadStockIntegrityAudit, STOCK_AUDIT_PREVIEW_LIMIT } from "@/lib/stock-integrity-audit";

type Audit = Awaited<ReturnType<typeof loadStockIntegrityAudit>>;

function quantity(value: string) {
  const [whole, decimals = ""] = value.split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + decimals.padEnd(3, "0");
}

const numbers = new Intl.NumberFormat("tr-TR");
const date = new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" });

function Count({ value }: { value: number }) {
  return <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold tabular-nums">{numbers.format(value)}</span>;
}

function Limit({ count }: { count: number }) {
  return count > STOCK_AUDIT_PREVIEW_LIMIT
    ? <p className="text-xs text-muted-foreground">İlk {STOCK_AUDIT_PREVIEW_LIMIT} kayıt gösteriliyor; toplam {numbers.format(count)} aday bulundu.</p>
    : null;
}

export default async function StockIntegrityPanel({ storeId }: { storeId: string }) {
  let audit: Audit | null = null;
  try {
    audit = await loadStockIntegrityAudit(storeId);
  } catch {
    // An unavailable scan is never presented as a clean result.
  }

  return (
    <main data-ui-page="stock-integrity" className="mx-auto max-w-6xl space-y-4 p-3 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link prefetch={false} href="/products" className="text-sm text-muted-foreground hover:underline">Ürün kataloğuna dön</Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Stok tutarlılık denetimi</h1>
          <p className="mt-1 text-sm text-muted-foreground">Stok kartları ve hareket kayıtları aynı veri anında karşılaştırılır. Kayıtlar değiştirilmez.</p>
        </div>
        <form method="get" action="/products">
          <input type="hidden" name="audit" value="1"/>
          <button type="submit" className="inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-4 text-sm font-semibold hover:bg-muted">Yeniden tara</button>
        </form>
      </header>
      {!audit ? (
        <p role="alert" className="rounded-xl border border-red-300 bg-card p-4 text-sm">Tarama tamamlanamadı. Sonuçlar doğrulanmadı; yeniden deneyin.</p>
      ) : <StockAuditResults audit={audit} />}
    </main>
  );
}

function StockAuditResults({ audit }: { audit: Audit }) {
  const c = audit.coverage;
  const findings = audit.balances.total + audit.movements.total + audit.scope.movements + audit.scope.inventories;
  return <>
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h2 className="text-lg font-semibold">{findings > 0 ? "İncelenmesi gereken kayıtlar var" : c.checked === 0 ? "Karşılaştırılabilecek stok geçmişi bulunmadı" : "Yapılan kontrollerde tutarsızlık bulunmadı"}</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {[
          ["Toplam ürün", c.products],
          ["Hareket toplamı karşılaştırılan", c.checked],
          ["Karşılaştırılamayan", c.products - c.checked],
        ].map(([label, value]) => <div key={label} className="rounded-lg bg-muted p-3">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{numbers.format(Number(value))}</p>
        </div>)}
      </div>
      <p className="text-sm text-muted-foreground">Hareket toplamı yalnızca sıfırdan başladığı gösterilebilen, başlangıç sırası belirsiz olmayan ve tüm satırları aritmetik olarak tutarlı geçmişler için hesaplanır. Bu, fiziksel sayımın veya eksiksiz geçmişin kanıtı değildir.</p>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        {[
          ["Mağazaya ait envanter kartı bulunamadı", c.missingInventory],
          ["Hareket geçmişi yok", c.noHistory],
          ["Eksik veya tutarsız hareket satırı var", c.incompleteHistory],
          ["Başlangıç bakiyesi veya sırası doğrulanamıyor", c.unanchored],
        ].map(([label, value]) => <div key={label} className="flex items-start justify-between gap-3 border-t border-border pt-2">
          <dt>{label}</dt><dd className="font-semibold tabular-nums">{numbers.format(Number(value))}</dd>
        </div>)}
      </dl>
    </section>
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Stok kartı – hareket toplamı farkları</h2><Count value={audit.balances.total}/></div>
      {audit.balances.rows.length === 0 ? <p className="text-sm text-muted-foreground">{c.checked ? "Karşılaştırılan ürünlerde fark bulunmadı." : "Karşılaştırılabilecek geçmiş bulunmadı."}</p> :
        <ul className="divide-y divide-border">{audit.balances.rows.map(row => (
          <li key={row.id} className="space-y-2 py-3">
            <Link prefetch={false} href={`/products/${encodeURIComponent(row.id)}/stock`} className="break-words font-medium hover:underline">{row.name}{!row.active ? " (Pasif)" : ""}</Link>
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-muted-foreground">Stok miktarı</dt><dd>{quantity(row.quantity)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Hareket toplamı</dt><dd>{quantity(row.movements)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Fark (stok − hareket)</dt><dd className="font-semibold text-red-700 dark:text-red-300">{quantity(row.difference)}</dd></div>
            </dl>
          </li>
        ))}</ul>}
      <Limit count={audit.balances.total}/>
    </section>
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Hareket satırı aritmetiği</h2><Count value={audit.movements.total}/></div>
      <p className="text-sm text-muted-foreground">Önceki stok + hareket miktarı = sonraki stok olmalıdır. Eksik önceki/sonraki değerler bu kontrole alınmaz.</p>
      {audit.movements.rows.length === 0 ? <p className="text-sm text-muted-foreground">Tam değerli hareket satırlarında aritmetik fark bulunmadı.</p> :
        <ul className="divide-y divide-border">{audit.movements.rows.map(row => (
          <li key={row.id} className="space-y-2 py-3 text-sm">
            <Link prefetch={false} href={`/products/${encodeURIComponent(row.productId)}/stock`} className="break-words font-medium hover:underline">{row.name}</Link>
            <p className="text-xs text-muted-foreground">{date.format(row.createdAt)} · <span className="break-all">{row.id}</span></p>
            <p>{quantity(row.before.toFixed(3))} + ({quantity(row.change.toFixed(3))}) = <strong>{quantity(row.after.toFixed(3))}</strong> (kayıtlı)</p>
          </li>
        ))}</ul>}
      <Limit count={audit.movements.total}/>
    </section>
    <section className="space-y-2 rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold">Mağaza kapsamı</h2>
      <p className="text-sm text-muted-foreground">Yalnız bu mağazanın başka mağaza ürününe bağlı kayıtları sayılır; yabancı ürün bilgisi gösterilmez.</p>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div className="flex justify-between gap-2"><dt>Hatalı stok hareketi bağlantıları</dt><dd className="font-semibold">{numbers.format(audit.scope.movements)}</dd></div>
        <div className="flex justify-between gap-2"><dt>Hatalı envanter bağlantıları</dt><dd className="font-semibold">{numbers.format(audit.scope.inventories)}</dd></div>
      </dl>
    </section>
    <p className="text-xs text-muted-foreground">Sonuçlar aday niteliktedir; satın alma, iade, sayım ve geçmiş aktarım kayıtları incelenmeden stok düzeltilmemelidir. Aynı ürün birden fazla kontrole takılabilir. Maliyet ve lot değerlemesi bu kapsamda değildir.</p>
  </>;
}
