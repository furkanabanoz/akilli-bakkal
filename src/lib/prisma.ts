
import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL ortam değişkeni tanımlanmamış.");
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaConstructor: typeof PrismaClient | undefined;
};

function createPrismaClient() {
  const adapter = new PrismaPg({ connectionString });

  return new PrismaClient({ adapter });
}

export const prisma =
  globalForPrisma.prismaConstructor === PrismaClient && globalForPrisma.prisma
    ? globalForPrisma.prisma
    : createPrismaClient();

globalForPrisma.prisma = prisma;
// Hot reload must not reuse a client created before the generated schema changed.
globalForPrisma.prismaConstructor = PrismaClient;
