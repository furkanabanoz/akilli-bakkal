import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // Rol ve aktiflik her istekte veritabanından doğrulanır.
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      role: true,
      storeId: true,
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
    user.authVersion !== session.user.authVersion
  ) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  if (user.role === "CASHIER") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const by = searchParams.get("by") === "barcode" ? "barcode" : "name";

  const minLength = by === "barcode" ? 3 : 2;

  if (q.length < minLength || q.length > 100) {
    return NextResponse.json({ products: [] });
  }

  const barcode = by === "barcode"
    ? await prisma.productBarcode.findUnique({
        where: { storeId_barcode: { storeId: user.storeId, barcode: q } },
        select: { productId: true },
      })
    : null;
  if (by === "barcode" && !barcode) return NextResponse.json({ products: [] });

  const found = await prisma.product.findMany({
    where: {
      storeId: user.storeId,
      ...(barcode
        ? { id: barcode.productId }
        : { name: { contains: q, mode: "insensitive" } }),
    },
    select: {
      id: true,
      name: true,
      unit: true,
      active: true,
      category: { select: { name: true, storeId: true } },
      inventory: { select: { quantity: true, storeId: true } },
      barcodes: {
        where: { storeId: user.storeId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { barcode: true },
      },
    },
    orderBy: { name: "asc" },
    take: 20,
  });

  const needle = q.toLocaleLowerCase("tr-TR");

  // Birebir eşleşenler listenin başına gelsin.
  const sorted = found.sort((a, b) => {
    const aExact = a.name.toLocaleLowerCase("tr-TR") === needle ? 0 : 1;
    const bExact = b.name.toLocaleLowerCase("tr-TR") === needle ? 0 : 1;
    return aExact - bExact;
  });

  return NextResponse.json({
    products: sorted.slice(0, 8).map((product) => ({
      id: product.id,
      name: product.name,
      unit: product.unit,
      active: product.active,
      category: product.category?.storeId === user.storeId ? product.category.name : null,
      stock: product.inventory?.storeId === user.storeId ? product.inventory.quantity.toString() : "0",
      barcodes: product.barcodes.map((item) => item.barcode),
    })),
  });
}
