
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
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

    if (!authResponse.ok || !authData.token) {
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

   console.log("BARKOD RAW DATA:", JSON.stringify(data, null, 2));
console.log("BARKOD STATUS:", barcodeResponse.status);
console.log("BARKOD CONTENT TYPE:", barcodeResponse.headers.get("content-type"));
    return NextResponse.json(data);

  } catch (error) {
    console.error("BARKODOKU ERROR:", error);

    return NextResponse.json(
      { error: "BarkodOku bağlantı hatası." },
      { status: 500 }
    );
  }
}
