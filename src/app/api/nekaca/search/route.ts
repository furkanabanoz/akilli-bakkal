
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    const q = request.nextUrl.searchParams.get("q");

    if (!q || q.trim().length < 2) {
      return NextResponse.json(
        { error: "En az 2 karakter girin." },
        { status: 400 }
      );
    }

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
    });

    const data = await response.json();

    if (!response.ok) {
      return NextResponse.json(
        { error: "Nekaça API isteği başarısız.", details: data },
        { status: response.status }
      );
    }

    return NextResponse.json(data);

  } catch {
    return NextResponse.json(
      { error: "Sunucu bağlantı hatası." },
      { status: 500 }
    );
  }
}
