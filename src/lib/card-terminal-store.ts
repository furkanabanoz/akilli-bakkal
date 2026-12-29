import "server-only";
import { prisma } from "@/lib/prisma";
import { decodeCardTerminalConfiguration, type CardTerminalConfiguration } from "@/lib/card-terminal";

export const CARD_TERMINAL_CONFIGURATION_SAVED = "CARD_TERMINAL_CONFIGURATION_SAVED";

export async function readCardTerminalConfiguration(storeId: string): Promise<CardTerminalConfiguration | null> {
  const snapshot = await prisma.auditEvent.findFirst({
    where: { storeId, action: CARD_TERMINAL_CONFIGURATION_SAVED },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { details: true },
  });
  return decodeCardTerminalConfiguration(snapshot?.details ?? null);
}

// Manual device metadata is an append-only, tenant-scoped configuration event.
// No card data, provider secrets or changes to the production database schema.
export async function writeCardTerminalConfiguration(storeId: string, actorUserId: string, config: CardTerminalConfiguration) {
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
    const previous = await tx.auditEvent.findFirst({
      where: { storeId, action: CARD_TERMINAL_CONFIGURATION_SAVED },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { createdAt: true },
    });
    const createdAt = new Date(Math.max(Date.now(), (previous?.createdAt.getTime() ?? 0) + 1));
    await tx.auditEvent.create({ data: {
      storeId, actorUserId, action: CARD_TERMINAL_CONFIGURATION_SAVED, createdAt,
      details: JSON.stringify({ ...config, mode: "MANUAL" }),
    } });
  });
}
