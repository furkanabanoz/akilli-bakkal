import Link from "next/link";
import { customerShoppingHistory } from "@/lib/customer-shopping-history";
import { paymentMethodLabel } from "@/lib/payment-labels";

type Filters = { from?: string; to?: string; historyPayment?: string; page?: string; tab?: string };
const money = (v: unknown) => Number(v ?? 0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"});
const date = (v: Date) => v.toLocaleString("tr-TR",{timeZone:"Europe/Istanbul",dateStyle:"medium",timeStyle:"short"});
const statuses = { COMPLETED:"Tamamlandı", PARTIALLY_RETURNED:"Kısmi iade", RETURNED:"İade edildi", VOIDED:"İptal" };
export default async function ShoppingHistory({storeId,customerId,filters}:{storeId:string;customerId:string;filters:Filters}) {
  const h = await customerShoppingHistory(storeId,customerId,filters);
  const base = "/customers/"+encodeURIComponent(customerId);
  const href = (tab:string,page=1) => {
    const q = new URLSearchParams({tab,page:String(page)});
    for (const k of ["from","to","historyPayment"] as const) if(filters[k]) q.set(k,filters[k]);
    return base+"?"+q.toString()+"#alisveris";
  };
  return <section id="alisveris" className="space-y-4 rounded-2xl border bg-card p-4">
    <h2 className="text-xl font-semibold">Alışveriş geçmişi</h2>
    <p className="text-sm text-muted-foreground">Müşteriye bağlı satış belgeleri. Net harcama, iptaller hariç satışlardan iadeler düşülerek hesaplanır. Tahsilatlar ayrıca gösterilir.</p>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {[["Net harcama",money(h.net)],["Satış sayısı",String(h.visits)],["Ortalama sepet",money(h.visits?h.net.div(h.visits):0)],["Son alışveriş",h.last?date(h.last):"—"]].map(([label,value])=><div key={label} className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="font-semibold tabular-nums">{value}</p></div>)}
    </div>
    <nav aria-label="Alışveriş geçmişi bölümleri" className="flex flex-wrap gap-2">
      {([["sales","Satışlar"],["products","Ürünler"],["payments","Tahsilatlar"],["returns","İadeler ve iptaller"]]).map(([tab,label])=><Link key={tab} href={href(tab)} aria-current={h.tab===tab?"page":undefined} className={"rounded-lg border px-3 py-2 text-sm "+(h.tab===tab?"bg-primary text-primary-foreground":"")}>{label}</Link>)}
    </nav>
    <form method="get" action={base+"#alisveris"} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="tab" value={h.tab}/>
      <label className="text-sm">Başlangıç<input className="block rounded border bg-background p-2" type="date" name="from" defaultValue={filters.from}/></label>
      <label className="text-sm">Bitiş<input className="block rounded border bg-background p-2" type="date" name="to" defaultValue={filters.to}/></label>
      {h.tab!=="payments"&&<label className="text-sm">Satış ödeme türü<select className="block rounded border bg-background p-2" name="historyPayment" defaultValue={filters.historyPayment??""}><option value="">Tümü</option>{(["CASH","CARD","CREDIT","MIXED"] as const).map(m=><option key={m} value={m}>{paymentMethodLabel(m)}</option>)}</select></label>}
      <button className="rounded-lg border px-4 py-2 text-sm font-semibold">Filtrele</button><Link href={base+"?tab="+h.tab+"#alisveris"} className="p-2 text-sm underline">Temizle</Link>
    </form>
    {h.tab==="returns"&&<p className="text-xs text-muted-foreground">Tarih ve ödeme filtreleri orijinal satış belgesine uygulanır.</p>}
    {h.tab==="products"&&<p className="text-xs text-muted-foreground">İptal edilmeyen satışlar; ilgili satış belgelerinin iadeleri düşülerek net miktar ve tutar hesaplanır.</p>}
    {h.tab==="payments"&&<p className="text-xs text-muted-foreground">Cari tahsilat ve tersleme kayıtları. Satış anındaki nakit/kart ödemeleri Satışlar bölümündedir.</p>}
    {h.count===0&&<p className="rounded-lg border p-4 text-sm">Bu filtrelere uygun kayıt bulunamadı.</p>}
    {h.sales.map(s=><details key={s.id} className="rounded-lg border p-3"><summary className="cursor-pointer font-medium">{date(s.createdAt)} · {money(s.total)} · {paymentMethodLabel(s.paymentMethod)} · {statuses[s.status]}</summary><p className="mt-2 text-xs">Belge: {s.id}</p><p className="text-sm">Net: {money(s.status==="VOIDED"?0:s.returns.filter(r=>r.type==="RETURN").reduce((n,r)=>n.minus(r.total),s.total))}</p>{s.payments.map(p=><p key={p.method} className="text-sm">{paymentMethodLabel(p.method)}: {money(p.amount)}</p>)}<ul className="mt-2 space-y-1 text-sm">{s.items.map(i=><li key={i.id}>{i.productName} · {i.quantity.toString()} {i.unit} × {money(i.unitPrice)} = {money(i.lineTotal)}</li>)}</ul></details>)}
    {h.products.map(p=><div key={JSON.stringify([p.productId,p.productName,p.unit])} className="flex flex-wrap justify-between gap-2 rounded-lg border p-3 text-sm"><div className="min-w-0"><p className="font-semibold">{p.productName}</p><p className="text-xs text-muted-foreground">Satılan: {p._sum.quantity?.toString()} · İade: {p.returnedQuantity.toString()} · Net: {p.netQuantity.toString()} {p.unit}</p></div><div className="text-right"><strong>{money(p.netAmount)}</strong><p className="text-xs text-muted-foreground">İade: {money(p.returnedAmount)}</p></div></div>)}
    {h.returns.map(r=><details key={r.id} className="rounded-lg border p-3"><summary className="cursor-pointer">{date(r.createdAt)} · {r.type==="RETURN"?"İade":"İptal"} · {money(r.total)} · {paymentMethodLabel(r.method)}</summary><p className="text-xs">Satış: {r.saleId}</p>{r.items.map(i=><p key={i.id} className="text-sm">{i.productName} · {i.quantity.toString()} · {money(i.lineTotal)}</p>)}</details>)}
    {h.payments.map(p=><div key={p.id} className="rounded-lg border p-3 text-sm"><p className="font-medium">{date(p.createdAt)} · {p.amount.gt(0)?"Tersleme / borç artışı":"Tahsilat"} · {money(p.amount.abs())}</p><p>{p.method?paymentMethodLabel(p.method):"—"} · İşlem sonrası bakiye: {money(p.balanceAfter)}</p>{p.note&&<p>{p.note}</p>}</div>)}
    <nav aria-label="Alışveriş geçmişi sayfaları" className="flex items-center justify-between gap-2 text-sm">
      {h.page>1?<Link href={href(h.tab,h.page-1)} className="rounded border p-2">Önceki</Link>:<span/>}<span>{h.page} / {h.pages} · {h.count} kayıt</span>{h.page<h.pages?<Link href={href(h.tab,h.page+1)} className="rounded border p-2">Sonraki</Link>:<span/>}
    </nav>
  </section>;
}
