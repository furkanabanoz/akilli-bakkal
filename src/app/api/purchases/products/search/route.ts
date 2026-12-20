import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit } from "@/lib/rate-limit";

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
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
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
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
