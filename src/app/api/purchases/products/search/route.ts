import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit } from "@/lib/rate-limit";
import { readBoundedJson } from "@/lib/bounded-json";
import type { InvoiceMatch } from "@/lib/purchase-import";

async function authenticatedUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      storeId: true,
      role: true,
      active: true,
      emailVerified: true,
      authVersion: true,
    },
  });
  if (
    !user ||
    !user.active ||
    !user.emailVerified ||
    user.storeId !== session.user.storeId ||
    user.authVersion !== session.user.authVersion ||
    (user.role !== "OWNER" && user.role !== "MANAGER")
  ) {
    return null;
  }
  return user;
}

export async function GET(request: Request) {
  const user = await authenticatedUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const rateLimit = await consumeRateLimit(
    "purchase-product-search",
    user.id,
    60,
    60_000,
  );
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      {
        status: 429,
        headers: {
          "Retry-After": String(rateLimit.retryAfterSeconds),
          "Cache-Control": "private, no-store",
        },
      },
    );
  }

  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 100) {
    return NextResponse.json({ products: [] });
  }

  const products = await prisma.product.findMany({
    where: {
      storeId: user.storeId,
      active: true,
      OR: [
        { name: { contains: query, mode: "insensitive" } },
        { barcodes: { some: { storeId: user.storeId, barcode: { contains: query } } } },
      ],
    },
    select: {
      id: true,
      name: true,
      unit: true,
      purchasePrice: true,
      packages: { where: { storeId: user.storeId, active: true }, select: { id: true, name: true, baseQuantity: true, baseUnitSnapshot: true } },
    },
    orderBy: { name: "asc" },
    take: 20,
  });

  return NextResponse.json(
    {
      products: products.map((product) => ({
        ...product,
        purchasePrice: Number(product.purchasePrice),
        packages: product.packages.filter(pack => pack.baseUnitSnapshot === product.unit).map(pack => ({ id: pack.id, name: pack.name, factor: pack.baseQuantity.toString() })),
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

// Read-only, bounded bulk lookup. Never matches an unknown barcode by a similar name.
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const user = await authenticatedUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers });
  const result = await readBoundedJson(request, 96_000);
  if (!result.ok) return NextResponse.json({ error: "invalid_request" }, { status: result.status, headers });
  const raw = result.value;
  if (!Array.isArray(raw) || !raw.length || raw.length > 100 ||
      raw.some(row => !row || typeof row.name !== "string" || typeof row.barcode !== "string" || row.name.length > 200 || row.barcode.length > 100))
    return NextResponse.json({ error: "invalid_request" }, { status: 400, headers });
  const rows = raw as { name: string; barcode: string }[];
  const limit = await consumeRateLimit("purchase-invoice-match", user.id, 12, 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers });
  const names = [...new Set(rows.filter(r => !r.barcode && r.name).map(r => r.name))];
  const barcodes = [...new Set(rows.filter(r => r.barcode).map(r => r.barcode))];
  const products = await prisma.product.findMany({
    where: { storeId: user.storeId, active: true, OR: [
      { name: { in: names } },
      { barcodes: { some: { storeId: user.storeId, barcode: { in: barcodes } } } },
    ] },
    select: { id: true, name: true, unit: true, purchasePrice: true,
      barcodes: { where: { storeId: user.storeId, barcode: { in: barcodes } },
        select: { barcode: true, package: { select: { id: true, active: true, storeId: true, productId: true, baseUnitSnapshot: true } } } },
      packages: { where: { storeId: user.storeId, active: true }, select: { id: true, name: true, baseQuantity: true, baseUnitSnapshot: true } },
    },
    take: 501,
  });
  // A truncated result cannot prove uniqueness.
  if (products.length > 500) return NextResponse.json({ error: "too_many_matches" }, { status: 422, headers });
  const matches: (InvoiceMatch | null)[] = rows.map(row => {
    const candidates = products.filter(p => row.barcode ? p.barcodes.some(b => b.barcode === row.barcode) : row.name && p.name === row.name);
    if (candidates.length !== 1) return null;
    const p = candidates[0];
    const linkedPack = row.barcode ? p.barcodes.find(b => b.barcode === row.barcode)?.package : null;
    const packages = p.packages.filter(pack => pack.baseUnitSnapshot === p.unit).map(pack => ({ id: pack.id, name: pack.name, factor: pack.baseQuantity.toString() }));
    if (linkedPack && (!linkedPack.active || linkedPack.storeId !== user.storeId || linkedPack.productId !== p.id ||
      linkedPack.baseUnitSnapshot !== p.unit || !packages.some(pack => pack.id === linkedPack.id))) return null;
    return { product: { id: p.id, name: p.name, unit: p.unit, purchasePrice: Number(p.purchasePrice), packages },
      ...(linkedPack ? { packageId: linkedPack.id } : {}) };
  });
  return NextResponse.json({ matches }, { headers });
}
