
"use client";

import { useState } from "react";

export default function UrunAra() {
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<{
    id: string; name: string; brand: string; url: string;
    price: { min: number; currency: string; offer_count: number; checked_at: string };
  }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState("");

  async function searchProducts() {
    if (loading || query.trim().length < 2) return;

    setLoading(true);
    setProducts([]);
    setSearched("");
    setError("");

    try {
      const response = await fetch(
        `/api/nekaca/search?q=${encodeURIComponent(query)}`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Arama başarısız.");
      }

      setProducts(data.items || []);
      setSearched(query.trim());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Bir hata oluştu."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4 sm:py-10">
      <h1 className="text-xl font-semibold">Ürün fiyatlarını karşılaştır</h1>
      <form className="grid gap-3 rounded-xl border bg-card p-4 text-sm sm:grid-cols-[1fr_auto]" onSubmit={event => {event.preventDefault(); void searchProducts();}}>
      <label htmlFor="price-search" className="font-medium sm:col-span-2">Ürün adı veya barkod</label>
      <input
        id="price-search" type="search" minLength={2} required
        className="rounded-lg border bg-background px-3 py-2"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Ürün adı veya barkod..."
      />

      <button className="rounded-lg bg-emerald-700 px-5 py-2 font-semibold text-white disabled:opacity-60" type="submit" disabled={loading || query.trim().length < 2}>
        {loading ? "Aranıyor…" : "Fiyat ara"}
      </button>
      <p className="text-xs text-muted-foreground sm:col-span-2">En az iki karakter girin. Nekaça fiyatları mağazanızın satış fiyatını değiştirmez.</p>
      </form>
      {error && <p role="alert">{error}</p>}
      <p role="status" className="text-sm">{searched && (products.length ? searched + " · " + products.length + " sonuç" : searched + " için sonuç bulunamadı.")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
      {products.map((product) => (
        <article className="space-y-2 rounded-xl border bg-card p-4 text-sm [&_a]:underline" key={product.id}>
          <h2 className="text-base font-semibold">{product.name}</h2>

          <p>Marka: {product.brand}</p>

          <h3 className="font-semibold text-emerald-700">
            En düşük fiyat:{" "}
            {product.price.min.toLocaleString("tr-TR")}{" "}
            {product.price.currency}
          </h3>

          <p>Teklif sayısı: {product.price.offer_count}</p>

          <p>
            Son kontrol:{" "}
            {new Date(product.price.checked_at).toLocaleString("tr-TR", {timeZone:"Europe/Istanbul"})}
          </p>

          <a href={product.url} target="_blank" rel="noreferrer">
            Nekaça&apos;da fiyatları incele
          </a>

          <p>
            Fiyatlar mağazalar tarafından değiştirilebilir.
          </p>

          <p>
            Fiyatlar:{" "}
            <a href="https://www.nekaca.com" target="_blank">
              Nekaça
            </a>
          </p>
        </article>
      ))}
      </div>
    </main>
  );
}
