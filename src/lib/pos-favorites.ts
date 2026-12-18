import "server-only";
import { prisma } from "./prisma";

export async function readPosFavorites(storeId: string) {
  try {
    const saved = await prisma.posFavoriteSet.findUnique({ where: { storeId } });
    return { productIds: saved?.productIds ?? [], available: true };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2021") {
      return { productIds: [], available: false };
    }
    throw error;
  }
}
