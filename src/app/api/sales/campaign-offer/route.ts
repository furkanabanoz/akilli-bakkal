import { getCommercialWriteError } from "@/lib/saas/tenant-access";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { calculateCampaignOffer, signCampaignOffer } from "@/lib/campaign-offer";
import type { CampaignRule } from "@/lib/campaign-rules";
import { readBoundedJson } from "@/lib/bounded-json";

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return Response.json({ error: "unauthorized" }, { status: 401 });
  const user = await prisma.user.findFirst({ where: { id: session.user.id, storeId: session.user.storeId,
    authVersion: session.user.authVersion, active: true, emailVerified: true }, select: { id: true, storeId: true } });
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const accessError = await getCommercialWriteError(user.storeId, "POS");
  if (accessError) return Response.json({ error: accessError }, { status: 403, headers: { "Cache-Control": "no-store" } });
  const parsed = await readBoundedJson(request, 32_000);
  if (!parsed.ok) return Response.json({ error: parsed.status === 413 ? "request_too_large" : "invalid" }, { status: parsed.status });
  const body = parsed.value as { items?: unknown; discount?: unknown } | null;
  if (!body || !Array.isArray(body.items) || body.items.length < 1 || body.items.length > 100 ||
      typeof body.discount !== "string" || !/^\d{1,10}(\.\d{1,2})?$/.test(body.discount)) return Response.json({ error: "invalid" }, { status: 400 });
  const items = body.items as { productId: unknown; quantity: unknown }[];
  if (items.some(item => !item || typeof item !== "object" || typeof item.productId !== "string" || item.productId.length === 0 || item.productId.length > 200 ||
      typeof item.quantity !== "string" || !/^\d{1,5}(\.\d{1,3})?$/.test(item.quantity)) ||
      new Set(items.map(item => item.productId)).size !== items.length) return Response.json({ error: "invalid" }, { status: 400 });
  try {
    const now = new Date();
    const [products, campaigns, nextCampaign] = await prisma.$transaction([
      prisma.product.findMany({ where: { storeId: user.storeId, active: true, id: { in: items.map(item => item.productId as string) } },
        select: { id: true, unit: true, categoryId: true, salePrice: true } }),
      prisma.campaign.findMany({ where: { storeId: user.storeId, active: true, startsAt: { lte: now }, endsAt: { gt: now } }, take: 1000 }),
      prisma.campaign.findFirst({ where: { storeId: user.storeId, active: true, startsAt: { gt: now } },
        orderBy: { startsAt: "asc" }, select: { startsAt: true } }),
    ]);
    if (products.length !== items.length || campaigns.length === 1000) throw new Error("CAMPAIGN_OFFER_INVALID");
    const lines = products.map(product => ({ productId: product.id, categoryId: product.categoryId, unit: product.unit,
      unitPrice: product.salePrice.toFixed(2), quantity: items.find(item => item.productId === product.id)!.quantity as string }));
    const rules = campaigns.map(item => ({ ...item, startsAt: item.startsAt.toISOString(), endsAt: item.endsAt.toISOString(),
      minimumQuantity: item.minimumQuantity.toString(), maximumDiscount: item.maximumDiscount?.toString() ?? null, value: item.value.toString() })) as CampaignRule[];
    // A higher-priority campaign starting soon also invalidates the current quote.
    const expiresAt = Math.min(now.getTime() + 60_000, nextCampaign?.startsAt.getTime() ?? Infinity,
      ...rules.map(rule => Date.parse(rule.endsAt)));
    const offer = { storeId: user.storeId, userId: user.id, expiresAt, lines, rules, discountInput: body.discount as string };
    const calculated = calculateCampaignOffer(offer, now);
    return Response.json({ ...calculated, token: signCampaignOffer(offer), expiresAt }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "campaign_offer_unavailable" }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
  }
}
