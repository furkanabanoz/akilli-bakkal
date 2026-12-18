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

  const rateLimit = await consumeRateLimit(
    "customer-search",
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
  const customerId = new URL(request.url).searchParams.get("id")?.trim();
  if (customerId ? customerId.length > 200 : query.length < 2 || query.length > 100) {
    return NextResponse.json({ customers: [] });
  }

  const customers = await prisma.customer.findMany({
    where: {
      storeId: user.storeId,
      active: true,
      ...(customerId ? { id: customerId } : { name: { contains: query, mode: "insensitive" as const } }),
    },
    select: { id: true, name: true, balance: true, creditLimit: true },
    orderBy: { name: "asc" },
    take: 20,
  });

  return NextResponse.json(
    { customers: customers.map((customer) => ({ ...customer, balance: customer.balance.toFixed(2), creditLimit: customer.creditLimit?.toFixed(2) ?? null })) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
