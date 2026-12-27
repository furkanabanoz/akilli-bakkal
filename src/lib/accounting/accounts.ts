import "server-only";

import type { AccountType, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

const DEFAULT_ACCOUNTS: {
  code: string;
  name: string;
  type: AccountType;
}[] = [
  { code: "100", name: "Kasa", type: "ASSET" },
  { code: "102", name: "Bankalar", type: "ASSET" },
  { code: "108", name: "POS Tahsilatları", type: "ASSET" },
  { code: "120", name: "Müşteriler", type: "ASSET" },
  { code: "131", name: "Ortaklardan Alacaklar", type: "ASSET" },
  { code: "127", name: "Diğer Ticari Alacaklar", type: "ASSET" },
  { code: "153", name: "Ticari Mallar", type: "ASSET" },
  { code: "159", name: "Verilen Sipariş Avansları", type: "ASSET" },
  { code: "191", name: "İndirilecek KDV", type: "ASSET" },
  { code: "197", name: "Sayım ve Tesellüm Noksanları", type: "ASSET" },
  { code: "300.01", name: "Kredi Kartı Borçları", type: "LIABILITY" },
  { code: "320", name: "Satıcılar", type: "LIABILITY" },
  { code: "329", name: "Diğer Ticari Borçlar", type: "LIABILITY" },
  { code: "331", name: "Ortaklara Borçlar", type: "LIABILITY" },
  { code: "340", name: "Alınan Sipariş Avansları", type: "LIABILITY" },
  { code: "391", name: "Hesaplanan KDV", type: "LIABILITY" },
  { code: "397", name: "Sayım ve Tesellüm Fazlaları", type: "LIABILITY" },
  { code: "500", name: "Sermaye", type: "EQUITY" },
  { code: "600", name: "Satış Gelirleri", type: "REVENUE" },
  { code: "610", name: "Satıştan İadeler", type: "REVENUE" },
  { code: "611", name: "Satış İskontoları", type: "REVENUE" },
  { code: "621", name: "Satılan Malların Maliyeti", type: "EXPENSE" },
  { code: "679", name: "Diğer Olağandışı Gelir ve Kârlar", type: "REVENUE" },
  { code: "689", name: "Diğer Olağandışı Gider ve Zararlar", type: "EXPENSE" },
  { code: "770", name: "Genel Giderler", type: "EXPENSE" },
];

export async function ensureDefaultAccountsInTransaction(
  tx: Prisma.TransactionClient,
  storeId: string,
) {
  if (!storeId) {
    throw new Error("STORE_REQUIRED");
  }

  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtext(${storeId}))
  `;

  const existing = await tx.chartOfAccount.findMany({
    where: { storeId },
    select: { code: true },
  });

  const existingCodes = new Set(
    existing.map((account) => account.code),
  );

  const missingAccounts = DEFAULT_ACCOUNTS.filter(
    (account) => !existingCodes.has(account.code),
  );

  if (missingAccounts.length > 0) {
    await tx.chartOfAccount.createMany({
      data: missingAccounts.map((account) => ({
        storeId,
        ...account,
        isSystem: true,
      })),
      skipDuplicates: true,
    });
  }

  return tx.chartOfAccount.findMany({
    where: { storeId },
    orderBy: { code: "asc" },
  });
}

export async function ensureDefaultAccounts(storeId: string) {
  return prisma.$transaction((tx) =>
    ensureDefaultAccountsInTransaction(tx, storeId),
  );
}

export async function verifyActivationAccounts(tx: Prisma.TransactionClient, storeId: string) {
  const accounts = await ensureDefaultAccountsInTransaction(tx, storeId);
  const byCode = new Map(accounts.map((account) => [account.code, account]));
  for (const required of DEFAULT_ACCOUNTS) {
    const account = byCode.get(required.code);
    if (!account?.isActive || account.type !== required.type) {
      throw new Error(`INVALID_ACTIVATION_ACCOUNT:${required.code}`);
    }
  }
}
