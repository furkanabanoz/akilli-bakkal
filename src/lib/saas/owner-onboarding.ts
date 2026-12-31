import "server-only";

import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";

/** Only observable setup milestones; never creates a sale, opens a cash session or activates accounting. */
export async function loadOwnerOnboarding() {
  const owner = await requireWorkspaceRole(["OWNER"], "/subscription");
  const store = await prisma.store.findUniqueOrThrow({
    where: { id: owner.storeId },
    select: {
      accountingStatus: true,
      products: {
        where: { active: true, salePrice: { gt: 0 } },
        select: { id: true },
        take: 1,
      },
      inventories: {
        where: {
          quantity: { gt: 0 },
          product: { storeId: owner.storeId, active: true, salePrice: { gt: 0 } },
        },
        select: { id: true },
        take: 1,
      },
      cashSessions: { select: { id: true }, take: 1 },
      sales: { where: { status: { not: "VOIDED" } }, select: { id: true }, take: 1 },
    },
  });
  // Only return coarse indicators; no product, staff, cash or sale identifiers/amounts.
  return {
    productReady: store.products.length > 0,
    stockAvailable: store.inventories.length > 0,
    cashOpenedBefore: store.cashSessions.length > 0,
    firstSaleRecorded: store.sales.length > 0,
    accountingStatus: store.accountingStatus,
  };
}

export function ownerOnboardingSteps(data: Awaited<ReturnType<typeof loadOwnerOnboarding>>) {
  return [
    { key: "account", label: "İşletme hesabını doğrula", done: true, description: "Doğrulanmış işletme sahibi oturumunuz hazır." },
    { key: "product", label: "İlk aktif ürünü hazırla", done: data.productReady, description: "Aktif bir ürün kaydedin ve pozitif satış fiyatını tanımlayın.", href: "/products", action: "Ürünleri yönet" },
    { key: "cash", label: "İlk kasa oturumunu aç", done: data.cashOpenedBefore, description: "Gerçek işletme açılış tutarını kontrol ederek kasa oturumu başlatın.", href: "/cash", action: "Kasa yönetimine git" },
    { key: "sale", label: "İlk gerçek satışı kaydet", done: data.firstSaleRecorded, description: "Gerçek müşteri alışverişi geldiğinde satış noktasını kullanın.", href: "/sales", action: "Satış noktasını aç" },
  ];
}
