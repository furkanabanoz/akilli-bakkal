
import { NextRequest, NextResponse } from "next/server";
import { getVerifiedUser } from "@/lib/auth-guard";
import { consumeRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await getVerifiedUser();
  if (!user) return NextResponse.json({ error: "Oturum gerekli." }, { status: 401 });
  try {
    const barcode = request.nextUrl.searchParams
      .get("barcode")
      ?.trim();

    if (!barcode || !/^\d{8,14}$/.test(barcode)) {
      return NextResponse.json(
        { error: "Geçerli bir barkod girin." },
        { status: 400 }
      );
    }

    const limit = await consumeRateLimit("barkodoku", user.storeId, 60, 60_000);
    if (!limit.allowed) return NextResponse.json({ error: "Arama sınırı aşıldı." }, {
      status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) },
    });

    const userKey = process.env.BARKODOKU_USER_KEY;
    const apiKey = process.env.BARKODOKU_API_KEY;

    if (!userKey || !apiKey) {
      console.error("BarkodOku API bilgileri eksik.");

      return NextResponse.json(
        { error: "API yapılandırması eksik." },
        { status: 500 }
      );
    }

    // 1. Token al
    const authResponse = await fetch(
      "https://barkodoku.com/api/auth/getToken",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userKey,
          apiKey,
        }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(6000),
      }
    );

    const authText = await authResponse.text();

    let authData;

    try {
      authData = JSON.parse(authText);
    } catch {
      console.error(
        "BarkodOku token cevabı JSON değil:",
        authResponse.status
      );

      return NextResponse.json(
        { error: "Token servisi geçerli cevap vermedi." },
        { status: 502 }
      );
    }

    if (!authResponse.ok || typeof authData?.token !== "string" || !authData.token || authData.token.length > 8192) {
      console.error(
        "BarkodOku kimlik doğrulama başarısız:",
        authResponse.status
      );

      return NextResponse.json(
        { error: "BarkodOku kimlik doğrulaması başarısız." },
        { status: 502 }
      );
    }

    // 2. Barkod sorgula
    const barcodeResponse = await fetch(
      "https://barkodoku.com/api/barcode",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authData.token}`,
        },
        body: JSON.stringify({ barcode }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(6000),
      }
    );

    const barcodeText = await barcodeResponse.text();

    let data;

    try {
      data = JSON.parse(barcodeText);
    } catch {
      console.error(
        "BarkodOku barkod cevabı JSON değil:",
        barcodeResponse.status
      );

      return NextResponse.json(
        { error: "Barkod servisi geçerli cevap vermedi." },
        { status: 502 }
      );
    }

    if (!barcodeResponse.ok) {
      console.error(
        "Barkod sorgusu başarısız:",
        barcodeResponse.status
      );

      return NextResponse.json(
        { error: "Barkod sorgusu başarısız." },
        { status: 502 }
      );
    }

    const items = Array.isArray(data) ? data.slice(0, 20).flatMap(item =>
      item && typeof item === "object" && item.barcode === barcode ? [{
        barcode,
        text: typeof item.text === "string" ? item.text.slice(0, 250) : undefined,
        priceCount: Array.isArray(item.prices) ? item.prices.length : 0,
      }] : []) : [];
    return NextResponse.json(items, { headers: { "Cache-Control": "private, no-store" } });

  } catch {
    return NextResponse.json(
      { error: "BarkodOku bağlantı hatası." },
      { status: 500 }
    );
  }
}
