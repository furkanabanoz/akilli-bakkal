
import { NextRequest, NextResponse } from "next/server";
import { consumeRateLimit } from "@/lib/rate-limit";

export async function GET(request: NextRequest) {
  try {
    const q = request.nextUrl.searchParams.get("q")?.trim();

    if (!q || q.length < 2 || q.length > 120) {
      return NextResponse.json(
        { error: "2–120 karakter girin." },
        { status: 400 }
      );
    }

    // This lookup also serves the public price comparison page. Bound the total
    // provider quota without trusting network identity headers from the caller.
    const limit = await consumeRateLimit("nekaca-public", "global", 90, 60_000);
    if (!limit.allowed) return NextResponse.json({ error: "Arama sınırı aşıldı." }, {
      status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) },
    });
    const apiKey = process.env.NEKACA_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { error: "API anahtarı tanımlanmamış." },
        { status: 500 }
      );
    }

    const url = new URL(
      "https://www.nekaca.com/api/v1/dev/search.php"
    );

    url.searchParams.set("q", q.trim());
    url.searchParams.set("limit", "10");

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: {
        "X-API-Key": apiKey,
      },
      next: { revalidate: 3600 },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: "Fiyat sağlayıcısı şu anda yanıt veremiyor." },
        { status: 502 }
      );
    }

    const data = await response.json() as { items?: unknown } | null;
    const items = Array.isArray(data?.items) ? data.items.slice(0, 10).flatMap((raw: unknown) => {
      if (!raw || typeof raw !== "object") return [];
      const item = raw as { id?: unknown; name?: unknown; brand?: unknown; url?: unknown;
        price?: { min?: unknown; currency?: unknown; offer_count?: unknown; checked_at?: unknown } };
      if ((typeof item.id !== "string" && typeof item.id !== "number") || typeof item.name !== "string" ||
        typeof item.url !== "string" || item.url.length > 1000 || typeof item.price?.min !== "number" ||
        !Number.isFinite(item.price.min)) return [];
      let url: URL;
      try { url = new URL(item.url); } catch { return []; }
      if (url.protocol !== "https:" || !["nekaca.com", "www.nekaca.com"].includes(url.hostname) ||
        url.username || url.password || url.port) return [];
      return [{
        id: item.id, name: item.name.slice(0, 250), brand: typeof item.brand === "string" ? item.brand.slice(0, 120) : "",
        url: url.href,
        price: { min: item.price.min, currency: typeof item.price.currency === "string" && /^[A-Z]{3}$/.test(item.price.currency) ? item.price.currency : "TRY",
          offer_count: Number.isSafeInteger(item.price.offer_count) ? item.price.offer_count : 0,
          checked_at: typeof item.price.checked_at === "string" ? item.price.checked_at.slice(0, 50) : "" },
      }];
    }) : [];
    return NextResponse.json({ items });

  } catch {
    return NextResponse.json(
      { error: "Sunucu bağlantı hatası." },
      { status: 500 }
    );
  }
}
