
"use client";

import { useState } from "react";

export default function UrunAra() {
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function searchProducts() {
    if (query.trim().length < 2) return;

    setLoading(true);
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
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Bir hata oluştu."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <h1>Ürün Fiyatlarını Ara</h1>

      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Ürün adı veya barkod..."
      />

      <button onClick={searchProducts} disabled={loading}>
        {loading ? "Aranıyor..." : "Ürün Ara"}
      </button>

      {error && <p>{error}</p>}

      {products.map((product) => (
        <article key={product.id}>
          <h2>{product.name}</h2>

          <p>Marka: {product.brand}</p>

          <h3>
            En düşük fiyat:{" "}
            {product.price.min.toLocaleString("tr-TR")}{" "}
            {product.price.currency}
          </h3>

          <p>Teklif sayısı: {product.price.offer_count}</p>

          <p>
            Son kontrol:{" "}
            {new Date(product.price.checked_at).toLocaleString("tr-TR")}
          </p>

          <a href={product.url} target="_blank" rel="noreferrer">
            Nekaça'da fiyatları incele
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
    </main>
  );
}
