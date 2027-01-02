# Sunucu erişim envanteri

TypeScript AST üzerinden üretilir: `node scripts/security-inventory.mjs --write`. Sayımlar proje tarafından açıkça sunulan işlemlerdir; otomatik HEAD/OPTIONS ayrı işlem sayılmaz. Envanter kapsamı dinamik test kapsamı değildir.

## Server Actions (92)

| Kaynak | İşlemler |
|---|---|
| [src/app/(workspace)/accounting/actions.ts](<src/app/(workspace)/accounting/actions.ts>) | `initializeAccounting`, `closeAccountingPeriod`, `beginAccountingTransition`, `valueEmptyOpeningStock`, `valueOpeningStock`, `reconcileOpeningBalance`, `activateAccounting`, `reconcileFinancialBalance`, `reverseOpeningBalance`, `cancelAccountingTransition`, `undoOpeningStock` |
| [src/app/(workspace)/accounting/party-opening-actions.ts](<src/app/(workspace)/accounting/party-opening-actions.ts>) | `submitPartyOpening` |
| [src/app/(workspace)/accounting/position-action.ts](<src/app/(workspace)/accounting/position-action.ts>) | `submitPosition` |
| [src/app/(workspace)/cash/actions.ts](<src/app/(workspace)/cash/actions.ts>) | `openCashSession`, `closeCashSession`, `createExpenseCategory`, `updateExpenseCategory`, `archiveExpenseCategory`, `restoreExpenseCategory`, `recordExpense`, `recordCashAdjustment` |
| [src/app/(workspace)/cash/plan/actions.ts](<src/app/(workspace)/cash/plan/actions.ts>) | `savePlan` |
| [src/app/(workspace)/categories/actions.ts](<src/app/(workspace)/categories/actions.ts>) | `createCategory`, `updateCategory`, `deleteCategory` |
| [src/app/(workspace)/customers/actions.ts](<src/app/(workspace)/customers/actions.ts>) | `saveCreditTerms`, `createCustomer`, `updateCustomer`, `archiveCustomer`, `restoreCustomer`, `recordCustomerPayment` |
| [src/app/(workspace)/customers/growth/actions.ts](<src/app/(workspace)/customers/growth/actions.ts>) | `assignCustomerGroup` |
| [src/app/(workspace)/customers/product-credit-actions.ts](<src/app/(workspace)/customers/product-credit-actions.ts>) | `previewCustomerProductCredit`, `settleCustomerProductCredit` |
| [src/app/(workspace)/customers/product-credit-activation-actions.ts](<src/app/(workspace)/customers/product-credit-activation-actions.ts>) | `enableCustomerProductCredit` |
| [src/app/(workspace)/customers/product-credit-reversal-actions.ts](<src/app/(workspace)/customers/product-credit-reversal-actions.ts>) | `reverseCustomerProductCredit` |
| [src/app/(workspace)/payment-verification-actions.ts](<src/app/(workspace)/payment-verification-actions.ts>) | `verifyPendingPayment` |
| [src/app/(workspace)/pos-devices/actions.ts](<src/app/(workspace)/pos-devices/actions.ts>) | `registerPosDevice`, `grantPosDeviceStaff`, `revokePosDevice`, `revokePosDeviceStaff` |
| [src/app/(workspace)/pos-devices/history/actions.ts](<src/app/(workspace)/pos-devices/history/actions.ts>) | `reviewOfflineReceipt` |
| [src/app/(workspace)/products/[id]/edit/actions.ts](<src/app/(workspace)/products/[id]/edit/actions.ts>) | `updateProduct` |
| [src/app/(workspace)/products/[id]/packages/actions.ts](<src/app/(workspace)/products/[id]/packages/actions.ts>) | `changePackageAction` |
| [src/app/(workspace)/products/[id]/stock/actions.ts](<src/app/(workspace)/products/[id]/stock/actions.ts>) | `addStockAction`, `removeStockAction`, `setStockCountAction` |
| [src/app/(workspace)/products/bulk-actions.ts](<src/app/(workspace)/products/bulk-actions.ts>) | `previewBulkProductChange`, `applyBulkProductChange` |
| [src/app/(workspace)/products/campaigns/actions.ts](<src/app/(workspace)/products/campaigns/actions.ts>) | `createCampaign`, `setCampaignActive` |
| [src/app/(workspace)/products/counts/actions.ts](<src/app/(workspace)/products/counts/actions.ts>) | `createCountAction`, `changeCountAction` |
| [src/app/(workspace)/products/import/actions.ts](<src/app/(workspace)/products/import/actions.ts>) | `importProducts` |
| [src/app/(workspace)/products/new/actions.ts](<src/app/(workspace)/products/new/actions.ts>) | `createProduct` |
| [src/app/(workspace)/products/pricing/actions.ts](<src/app/(workspace)/products/pricing/actions.ts>) | `applyBulkPrices` |
| [src/app/(workspace)/purchases/actions.ts](<src/app/(workspace)/purchases/actions.ts>) | `createPurchase` |
| [src/app/(workspace)/purchases/orders/actions.ts](<src/app/(workspace)/purchases/orders/actions.ts>) | `createProcurementDraft`, `changeProcurementStatus` |
| [src/app/(workspace)/sales/actions.ts](<src/app/(workspace)/sales/actions.ts>) | `completeSale`, `returnSale`, `cancelSale` |
| [src/app/(workspace)/sales/payment-terminal/actions.ts](<src/app/(workspace)/sales/payment-terminal/actions.ts>) | `saveCardTerminal` |
| [src/app/(workspace)/sales/pos-tools-actions.ts](<src/app/(workspace)/sales/pos-tools-actions.ts>) | `savePosFavorites`, `collectPosCustomerPayment` |
| [src/app/(workspace)/smart-assistant/actions.ts](<src/app/(workspace)/smart-assistant/actions.ts>) | `saveAssistantSettings`, `updateRecommendationState`, `askAssistant` |
| [src/app/(workspace)/staff/actions.ts](<src/app/(workspace)/staff/actions.ts>) | `createStaff`, `updateStaff` |
| [src/app/(workspace)/suppliers/[id]/return-action.ts](<src/app/(workspace)/suppliers/[id]/return-action.ts>) | `submitSupplierReturn` |
| [src/app/(workspace)/suppliers/actions.ts](<src/app/(workspace)/suppliers/actions.ts>) | `createSupplier`, `updateSupplier`, `archiveSupplier`, `restoreSupplier`, `deleteArchivedSupplier`, `recordSupplierPayment` |
| [src/app/(workspace)/support/actions.ts](<src/app/(workspace)/support/actions.ts>) | `ownerServiceAction` |
| [src/app/davet/actions.ts](<src/app/davet/actions.ts>) | `activateInvitation` |
| [src/app/forgot-password/actions.ts](<src/app/forgot-password/actions.ts>) | `requestPasswordReset` |
| [src/app/platform/(secure)/actions.ts](<src/app/platform/(secure)/actions.ts>) | `platformMutation` |
| [src/app/platform/(secure)/invitations/actions.ts](<src/app/platform/(secure)/invitations/actions.ts>) | `issueInvitation`, `updateInvitation`, `issueAssistedVerification` |
| [src/app/platform/(secure)/operations/actions.ts](<src/app/platform/(secure)/operations/actions.ts>) | `closeOtherSessions` |
| [src/app/platform/(secure)/service/actions.ts](<src/app/platform/(secure)/service/actions.ts>) | `platformServiceAction` |
| [src/app/platform/login/actions.ts](<src/app/platform/login/actions.ts>) | `loginPlatformAction` |
| [src/app/platform/logout/actions.ts](<src/app/platform/logout/actions.ts>) | `logoutPlatformAction` |
| [src/app/register/actions.ts](<src/app/register/actions.ts>) | `registerStore`, `resendVerificationEmail`, `verifyEmail` |
| [src/app/reset-password/actions.ts](<src/app/reset-password/actions.ts>) | `resetPassword` |

## HTTP işleyicileri (20 yöntem, 18 rota)

| Kaynak | Yöntem |
|---|---|
| [src/app/(workspace)/accounting/books/route.ts](<src/app/(workspace)/accounting/books/route.ts>) | `GET` |
| [src/app/(workspace)/accounting/trial-balance/route.ts](<src/app/(workspace)/accounting/trial-balance/route.ts>) | `GET` |
| [src/app/(workspace)/customers/[id]/statement/route.ts](<src/app/(workspace)/customers/[id]/statement/route.ts>) | `GET` |
| [src/app/(workspace)/products/counts/[id]/export/route.ts](<src/app/(workspace)/products/counts/[id]/export/route.ts>) | `GET` |
| [src/app/(workspace)/reports/export/route.ts](<src/app/(workspace)/reports/export/route.ts>) | `GET` |
| [src/app/(workspace)/suppliers/[id]/statement/route.ts](<src/app/(workspace)/suppliers/[id]/statement/route.ts>) | `GET` |
| [src/app/api/auth/[...nextauth]/route.ts](<src/app/api/auth/[...nextauth]/route.ts>) | `GET`, `POST` |
| [src/app/api/barkodoku/search/route.ts](<src/app/api/barkodoku/search/route.ts>) | `GET` |
| [src/app/api/customers/search/route.ts](<src/app/api/customers/search/route.ts>) | `GET` |
| [src/app/api/nekaca/search/route.ts](<src/app/api/nekaca/search/route.ts>) | `GET` |
| [src/app/api/offline/catalog/route.ts](<src/app/api/offline/catalog/route.ts>) | `GET` |
| [src/app/api/offline/device-status/route.ts](<src/app/api/offline/device-status/route.ts>) | `POST` |
| [src/app/api/offline/sales/route.ts](<src/app/api/offline/sales/route.ts>) | `POST` |
| [src/app/api/offline/sealed-sales/route.ts](<src/app/api/offline/sealed-sales/route.ts>) | `POST` |
| [src/app/api/pos-health/route.ts](<src/app/api/pos-health/route.ts>) | `GET` |
| [src/app/api/products/search/route.ts](<src/app/api/products/search/route.ts>) | `GET` |
| [src/app/api/purchases/products/search/route.ts](<src/app/api/purchases/products/search/route.ts>) | `GET`, `POST` |
| [src/app/api/sales/campaign-offer/route.ts](<src/app/api/sales/campaign-offer/route.ts>) | `POST` |

## Sunucu sayfaları (62, ayrı okuma yüzeyi)

- [src/app/(workspace)/accounting/backups/page.tsx](<src/app/(workspace)/accounting/backups/page.tsx>)
- [src/app/(workspace)/accounting/page.tsx](<src/app/(workspace)/accounting/page.tsx>)
- [src/app/(workspace)/accounting/pos-reconciliation/page.tsx](<src/app/(workspace)/accounting/pos-reconciliation/page.tsx>)
- [src/app/(workspace)/cash/page.tsx](<src/app/(workspace)/cash/page.tsx>)
- [src/app/(workspace)/cash/plan/page.tsx](<src/app/(workspace)/cash/plan/page.tsx>)
- [src/app/(workspace)/categories/page.tsx](<src/app/(workspace)/categories/page.tsx>)
- [src/app/(workspace)/customers/[id]/page.tsx](<src/app/(workspace)/customers/[id]/page.tsx>)
- [src/app/(workspace)/customers/growth/page.tsx](<src/app/(workspace)/customers/growth/page.tsx>)
- [src/app/(workspace)/customers/page.tsx](<src/app/(workspace)/customers/page.tsx>)
- [src/app/(workspace)/insights/page.tsx](<src/app/(workspace)/insights/page.tsx>)
- [src/app/(workspace)/intelligence/page.tsx](<src/app/(workspace)/intelligence/page.tsx>)
- [src/app/(workspace)/offline-setup/page.tsx](<src/app/(workspace)/offline-setup/page.tsx>)
- [src/app/(workspace)/page.tsx](<src/app/(workspace)/page.tsx>)
- [src/app/(workspace)/pos-devices/history/page.tsx](<src/app/(workspace)/pos-devices/history/page.tsx>)
- [src/app/(workspace)/pos-devices/page.tsx](<src/app/(workspace)/pos-devices/page.tsx>)
- [src/app/(workspace)/products/[id]/edit/page.tsx](<src/app/(workspace)/products/[id]/edit/page.tsx>)
- [src/app/(workspace)/products/[id]/packages/page.tsx](<src/app/(workspace)/products/[id]/packages/page.tsx>)
- [src/app/(workspace)/products/[id]/page.tsx](<src/app/(workspace)/products/[id]/page.tsx>)
- [src/app/(workspace)/products/[id]/stock/page.tsx](<src/app/(workspace)/products/[id]/stock/page.tsx>)
- [src/app/(workspace)/products/[id]/supplier-prices/page.tsx](<src/app/(workspace)/products/[id]/supplier-prices/page.tsx>)
- [src/app/(workspace)/products/analysis/page.tsx](<src/app/(workspace)/products/analysis/page.tsx>)
- [src/app/(workspace)/products/campaigns/page.tsx](<src/app/(workspace)/products/campaigns/page.tsx>)
- [src/app/(workspace)/products/counts/[id]/page.tsx](<src/app/(workspace)/products/counts/[id]/page.tsx>)
- [src/app/(workspace)/products/counts/page.tsx](<src/app/(workspace)/products/counts/page.tsx>)
- [src/app/(workspace)/products/import/page.tsx](<src/app/(workspace)/products/import/page.tsx>)
- [src/app/(workspace)/products/labels/page.tsx](<src/app/(workspace)/products/labels/page.tsx>)
- [src/app/(workspace)/products/new/page.tsx](<src/app/(workspace)/products/new/page.tsx>)
- [src/app/(workspace)/products/page.tsx](<src/app/(workspace)/products/page.tsx>)
- [src/app/(workspace)/products/pricing/page.tsx](<src/app/(workspace)/products/pricing/page.tsx>)
- [src/app/(workspace)/purchases/orders/page.tsx](<src/app/(workspace)/purchases/orders/page.tsx>)
- [src/app/(workspace)/purchases/page.tsx](<src/app/(workspace)/purchases/page.tsx>)
- [src/app/(workspace)/reports/page.tsx](<src/app/(workspace)/reports/page.tsx>)
- [src/app/(workspace)/sales/history/[id]/page.tsx](<src/app/(workspace)/sales/history/[id]/page.tsx>)
- [src/app/(workspace)/sales/history/page.tsx](<src/app/(workspace)/sales/history/page.tsx>)
- [src/app/(workspace)/sales/page.tsx](<src/app/(workspace)/sales/page.tsx>)
- [src/app/(workspace)/sales/payment-terminal/page.tsx](<src/app/(workspace)/sales/payment-terminal/page.tsx>)
- [src/app/(workspace)/smart-assistant/page.tsx](<src/app/(workspace)/smart-assistant/page.tsx>)
- [src/app/(workspace)/staff/page.tsx](<src/app/(workspace)/staff/page.tsx>)
- [src/app/(workspace)/subscription-required/page.tsx](<src/app/(workspace)/subscription-required/page.tsx>)
- [src/app/(workspace)/subscription/page.tsx](<src/app/(workspace)/subscription/page.tsx>)
- [src/app/(workspace)/suppliers/[id]/page.tsx](<src/app/(workspace)/suppliers/[id]/page.tsx>)
- [src/app/(workspace)/suppliers/page.tsx](<src/app/(workspace)/suppliers/page.tsx>)
- [src/app/(workspace)/support/page.tsx](<src/app/(workspace)/support/page.tsx>)
- [src/app/davet/page.tsx](<src/app/davet/page.tsx>)
- [src/app/demo/page.tsx](<src/app/demo/page.tsx>)
- [src/app/forgot-password/page.tsx](<src/app/forgot-password/page.tsx>)
- [src/app/login/page.tsx](<src/app/login/page.tsx>)
- [src/app/platform/(secure)/analytics/page.tsx](<src/app/platform/(secure)/analytics/page.tsx>)
- [src/app/platform/(secure)/audit/page.tsx](<src/app/platform/(secure)/audit/page.tsx>)
- [src/app/platform/(secure)/billing/page.tsx](<src/app/platform/(secure)/billing/page.tsx>)
- [src/app/platform/(secure)/invitations/page.tsx](<src/app/platform/(secure)/invitations/page.tsx>)
- [src/app/platform/(secure)/operations/page.tsx](<src/app/platform/(secure)/operations/page.tsx>)
- [src/app/platform/(secure)/page.tsx](<src/app/platform/(secure)/page.tsx>)
- [src/app/platform/(secure)/service/page.tsx](<src/app/platform/(secure)/service/page.tsx>)
- [src/app/platform/(secure)/stores/[id]/page.tsx](<src/app/platform/(secure)/stores/[id]/page.tsx>)
- [src/app/platform/login/page.tsx](<src/app/platform/login/page.tsx>)
- [src/app/pos-offline/page.tsx](<src/app/pos-offline/page.tsx>)
- [src/app/register/page.tsx](<src/app/register/page.tsx>)
- [src/app/tanitim/page.tsx](<src/app/tanitim/page.tsx>)
- [src/app/verify-email/page.tsx](<src/app/verify-email/page.tsx>)
- [src/app/verify-email/resend/page.tsx](<src/app/verify-email/resend/page.tsx>)
- [src/app/yardim/page.tsx](<src/app/yardim/page.tsx>)

## Dosya ve yönetim sınırı

CSV içe aktarma ve şablon indirme istemcide ayrıştırılır; yazma `importProducts` ile yapılır. Ekstre, mizan, defter, sayım ve rapor CSV çıkışları HTTP listesindedir. [Reset](scripts/production-data-reset.ts), [şifreli yedek](scripts/backup-database.ts), [restore doğrulaması](scripts/verify-backup-restore.ts) ve [saklama](scripts/backup-retention.ts) operatör komutlarıdır, HTTP üzerinden çağrılmaz. NextAuth giriş, çıkış, oturum ve CSRF alt işlemleri aynı dinamik GET/POST işleyicisindedir.
