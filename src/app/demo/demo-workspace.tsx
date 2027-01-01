"use client";

import { useReducer, useState } from "react";
import { Banknote, CreditCard, Minus, Plus, Search, ShoppingCart, RotateCcw, Package, AlertTriangle } from "lucide-react";
import { demoProducts, demoCart, demoReduce, initialDemo, type DemoPayment } from "@/lib/guest-demo";

const money = (amount: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(amount / 100);
const panel = "min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5";
const iconButton = "inline-grid size-10 shrink-0 place-items-center rounded-lg border border-border hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40";

export default function DemoWorkspace() {
  const [state, dispatch] = useReducer(demoReduce, undefined, initialDemo);
  const [query, setQuery] = useState("");
  const [payment, setPayment] = useState<DemoPayment>("CASH");
  const cart = demoCart(state);
  const search = query.trim().toLocaleLowerCase("tr-TR");
  const visible = demoProducts.filter(p => (p.name + " " + p.id + " " + p.category).toLocaleLowerCase("tr-TR").includes(search));
  const low = demoProducts.filter(p => state.stock[p.id] <= p.minimum);
  return <div className="space-y-5" data-testid="guest-demo">
    <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Örnek işletme özeti">
      {[[ "Örnek satış toplamı", money(state.cash + state.card), "demo-revenue" ], ["Nakit hareketi", money(state.cash), "demo-cash"], ["Kart hareketi", money(state.card), "demo-card"], ["Tamamlanan satış", String(state.saleCount), "demo-sale-count"]].map(([label,value,testId]) => <div key={testId} className={panel}><p className="text-xs font-medium text-muted-foreground sm:text-sm">{label}</p><p data-testid={testId} className="mt-2 break-words text-xl font-semibold tabular-nums sm:text-2xl">{value}</p></div>)}
    </section>
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start">
      <section className={panel} aria-labelledby="demo-catalog">
        <div className="flex items-center justify-between gap-2"><h2 id="demo-catalog" className="flex items-center gap-2 text-lg font-semibold"><Package size={20} aria-hidden="true" /> Örnek ürünler</h2><span className="text-xs text-muted-foreground">6 ürün</span></div>
        <label className="mt-4 flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background px-3 focus-within:ring-2 focus-within:ring-brand-600"><Search size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" /><span className="sr-only">Ürün veya demo kodu ara</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Ürün veya kod (D001)" maxLength={60} className="w-full min-w-0 bg-transparent py-3 text-sm outline-none" /></label>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {visible.map(product => <article key={product.id} className="rounded-xl border border-border p-4" data-testid={`demo-product-${product.id}`}>
            <p className="text-xs text-muted-foreground">{product.category} · {product.id}</p><h3 className="mt-1 font-semibold">{product.name}</h3>
            <p className="mt-2 text-xl font-semibold tabular-nums">{money(product.price)}</p>
            <div className="mt-3 flex items-center justify-between gap-2"><p data-testid={`demo-stock-${product.id}`} className="text-sm text-muted-foreground">Stok: {state.stock[product.id]}</p><button type="button" disabled={state.cart[product.id] >= state.stock[product.id]} onClick={() => dispatch({type:"add",id:product.id})} aria-label={product.name + " sepete ekle"} className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-emerald-800 px-3 text-sm font-medium text-white hover:bg-emerald-900 disabled:opacity-40"><Plus size={16} aria-hidden="true"/> Ekle</button></div>
          </article>)}
          {!visible.length && <p className="col-span-full rounded-lg bg-muted p-4 text-sm text-muted-foreground">Aramanıza uygun örnek ürün yok.</p>}
        </div>
      </section>
      <section className={panel} aria-labelledby="demo-cart-title">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="demo-cart-title" className="flex items-center gap-2 text-lg font-semibold"><ShoppingCart size={20} aria-hidden="true" /> Örnek sepet</h2><button type="button" disabled={!cart.units} onClick={() => dispatch({type:"clear"})} className="min-h-10 px-2 text-sm font-medium text-muted-foreground underline disabled:opacity-40">Sepeti temizle</button></div>
        {cart.lines.length ? <div className="mt-3 divide-y divide-border">
          {cart.lines.map(line => <div key={line.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="font-medium">{line.name}</p><p className="text-sm tabular-nums text-muted-foreground">{money(line.subtotal)}</p></div><div className="flex items-center gap-2"><button type="button" onClick={() => dispatch({type:"remove",id:line.id})} aria-label={line.name + " azalt"} className={iconButton}><Minus size={16} aria-hidden="true"/></button><span className="w-7 text-center font-medium tabular-nums">{line.quantity}</span><button type="button" disabled={line.quantity >= state.stock[line.id]} onClick={() => dispatch({type:"add",id:line.id})} aria-label={line.name + " artır"} className={iconButton}><Plus size={16} aria-hidden="true"/></button></div></div>)}
        </div> : <div className="mt-4 flex min-h-32 flex-col items-center justify-center rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground"><ShoppingCart size={29} aria-hidden="true" className="mb-2 opacity-50"/>Sepetiniz boş. Örnek ürünlerden birini ekleyin.</div>}
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-border pt-4"><div><p className="text-sm text-muted-foreground">Ödenecek toplam (simülasyon)</p><p className="mt-1 text-xs text-muted-foreground">{cart.units} adet</p></div><p data-testid="demo-cart-total" className="text-2xl font-semibold tabular-nums">{money(cart.total)}</p></div>
        <fieldset className="mt-4"><legend className="mb-2 text-sm font-semibold">Örnek ödeme yöntemi</legend><div className="grid grid-cols-2 gap-2">
          {([{value:"CASH",label:"Nakit",icon:Banknote},{value:"CARD",label:"Kart",icon:CreditCard}] as const).map(({value,label,icon:Icon}) => <label key={value} className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium ${payment===value?"border-emerald-700 bg-emerald-50 text-emerald-950 dark:border-emerald-400 dark:bg-emerald-950 dark:text-emerald-100":"border-border"}`}><input type="radio" name="demo-payment" value={value} checked={payment===value} onChange={() => setPayment(value)} className="accent-emerald-700"/><Icon size={18} aria-hidden="true"/>{label}</label>)}
        </div></fieldset>
        <button type="button" disabled={!cart.units} onClick={() => dispatch({type:"sale",payment})} className="mt-4 min-h-12 w-full rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-40">Örnek satışı tamamla</button>
        <p role="status" className="mt-3 min-h-10 text-sm text-muted-foreground">{state.message}</p>
      </section>
    </div>
    <div className="grid gap-5 lg:grid-cols-2">
      <section className={panel}><h2 className="text-lg font-semibold">Son örnek satışlar</h2>{state.sales.length ? <ul className="mt-3 divide-y divide-border">{state.sales.map(sale => <li key={sale.number} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><div><p className="font-medium">Örnek satış #{sale.number}</p><p className="text-muted-foreground">{sale.units} adet · {sale.payment === "CASH" ? "Nakit" : "Kart"}</p></div><p className="font-semibold tabular-nums">{money(sale.total)}</p></li>)}</ul> : <p className="mt-4 text-sm text-muted-foreground">Henüz örnek satış tamamlanmadı.</p>}</section>
      <section className={panel}><h2 className="text-lg font-semibold">Örnek stok uyarıları</h2><p className="mt-1 text-sm text-muted-foreground">Bu demo, minimum stok kuralının basit bir örneğidir; gerçek Akıllı Asistan analizi değildir.</p>{low.length ? <ul className="mt-3 space-y-2">{low.map(p => <li key={p.id} className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><AlertTriangle size={18} className="shrink-0" aria-hidden="true"/><span><strong>{p.name}</strong> · stok {state.stock[p.id]}, minimum {p.minimum}</span></li>)}</ul> : <p className="mt-4 rounded-lg bg-muted p-3 text-sm text-muted-foreground">Örnek stoklarda şimdilik kritik ürün yok.</p>}</section>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">Gerçek mağaza verileri hiçbir aşamada okunmaz veya kaydedilmez.</p><button type="button" onClick={() => {dispatch({type:"reset"});setQuery("");setPayment("CASH");}} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-muted"><RotateCcw size={16} aria-hidden="true"/> Demoyu sıfırla</button></div>
  </div>;
}
