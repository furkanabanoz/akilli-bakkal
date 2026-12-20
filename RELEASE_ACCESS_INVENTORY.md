# v1.0 erişim envanteri

Kaynak envanteridir. OWNER/MANAGER/CASHIER, oturumsuz, mağaza dışı, geçersiz girdi, tekrar ve eşzamanlılık kombinasyonlarının tamamı işlem başına doğrulanmadı. Seçili doğrulanmış senaryolar için [güvenlik raporuna](SECURITY_AUDIT_REPORT.md) bakın.

## HTTP işleyicileri (19)

| Kaynak | İşlemler |
|---|---|
| [src/app/(workspace)/accounting/books/route.ts](<src/app/(workspace)/accounting/books/route.ts>) | `GET` |
| [src/app/(workspace)/accounting/trial-balance/route.ts](<src/app/(workspace)/accounting/trial-balance/route.ts>) | `GET` |
| [src/app/(workspace)/customers/[id]/statement/route.ts](<src/app/(workspace)/customers/[id]/statement/route.ts>) | `GET` |
| [src/app/(workspace)/products/counts/[id]/export/route.ts](<src/app/(workspace)/products/counts/[id]/export/route.ts>) | `GET` |
| [src/app/(workspace)/reports/export/route.ts](<src/app/(workspace)/reports/export/route.ts>) | `GET` |
| [src/app/(workspace)/suppliers/[id]/statement/route.ts](<src/app/(workspace)/suppliers/[id]/statement/route.ts>) | `GET` |
| [src/app/api/auth/[...nextauth]/route.ts](<src/app/api/auth/[...nextauth]/route.ts>) | `GET`, `POST` (NextAuth handler takma adları) |
| [src/app/api/barkodoku/search/route.ts](<src/app/api/barkodoku/search/route.ts>) | `GET` |
| [src/app/api/customers/search/route.ts](<src/app/api/customers/search/route.ts>) | `GET` |
| [src/app/api/nekaca/search/route.ts](<src/app/api/nekaca/search/route.ts>) | `GET` |
| [src/app/api/offline/catalog/route.ts](<src/app/api/offline/catalog/route.ts>) | `GET` |
| [src/app/api/offline/device-status/route.ts](<src/app/api/offline/device-status/route.ts>) | `POST` |
| [src/app/api/offline/sales/route.ts](<src/app/api/offline/sales/route.ts>) | `POST` |
| [src/app/api/offline/sealed-sales/route.ts](<src/app/api/offline/sealed-sales/route.ts>) | `POST` |
| [src/app/api/pos-health/route.ts](<src/app/api/pos-health/route.ts>) | `GET` |
| [src/app/api/products/search/route.ts](<src/app/api/products/search/route.ts>) | `GET` |
| [src/app/api/purchases/products/search/route.ts](<src/app/api/purchases/products/search/route.ts>) | `GET` |
| [src/app/api/sales/campaign-offer/route.ts](<src/app/api/sales/campaign-offer/route.ts>) | `POST` |

## Server Action işlemleri (67)

| Kaynak | İşlemler |
|---|---|
| [src/app/(workspace)/accounting/actions.ts](<src/app/(workspace)/accounting/actions.ts>) | `initializeAccounting`, `closeAccountingPeriod`, `beginAccountingTransition`, `valueOpeningStock`, `reconcileOpeningBalance`, `activateAccounting`, `reconcileFinancialBalance`, `reverseOpeningBalance`, `cancelAccountingTransition`, `undoOpeningStock` |
| [src/app/(workspace)/accounting/party-opening-actions.ts](<src/app/(workspace)/accounting/party-opening-actions.ts>) | `submitPartyOpening` |
| [src/app/(workspace)/cash/actions.ts](<src/app/(workspace)/cash/actions.ts>) | `openCashSession`, `closeCashSession`, `createExpenseCategory`, `updateExpenseCategory`, `archiveExpenseCategory`, `restoreExpenseCategory`, `recordExpense`, `recordCashAdjustment` |
| [src/app/(workspace)/cash/plan/actions.ts](<src/app/(workspace)/cash/plan/actions.ts>) | `savePlan` |
| [src/app/(workspace)/categories/actions.ts](<src/app/(workspace)/categories/actions.ts>) | `createCategory`, `updateCategory`, `deleteCategory` |
| [src/app/(workspace)/customers/actions.ts](<src/app/(workspace)/customers/actions.ts>) | `saveCreditTerms`, `createCustomer`, `updateCustomer`, `archiveCustomer`, `recordCustomerPayment` |
| [src/app/(workspace)/pos-devices/actions.ts](<src/app/(workspace)/pos-devices/actions.ts>) | `registerPosDevice`, `grantPosDeviceStaff`, `revokePosDevice`, `revokePosDeviceStaff` |
| [src/app/(workspace)/pos-devices/history/actions.ts](<src/app/(workspace)/pos-devices/history/actions.ts>) | `reviewOfflineReceipt` |
| [src/app/(workspace)/products/[id]/edit/actions.ts](<src/app/(workspace)/products/[id]/edit/actions.ts>) | `updateProduct` |
| [src/app/(workspace)/products/[id]/packages/actions.ts](<src/app/(workspace)/products/[id]/packages/actions.ts>) | `changePackageAction` |
| [src/app/(workspace)/products/[id]/stock/actions.ts](<src/app/(workspace)/products/[id]/stock/actions.ts>) | `addStockAction`, `removeStockAction`, `setStockCountAction` |
| [src/app/(workspace)/products/campaigns/actions.ts](<src/app/(workspace)/products/campaigns/actions.ts>) | `createCampaign`, `setCampaignActive` |
| [src/app/(workspace)/products/counts/actions.ts](<src/app/(workspace)/products/counts/actions.ts>) | `createCountAction`, `changeCountAction` |
| [src/app/(workspace)/products/import/actions.ts](<src/app/(workspace)/products/import/actions.ts>) | `importProducts` |
| [src/app/(workspace)/products/new/actions.ts](<src/app/(workspace)/products/new/actions.ts>) | `createProduct` |
| [src/app/(workspace)/products/pricing/actions.ts](<src/app/(workspace)/products/pricing/actions.ts>) | `applyBulkPrices` |
| [src/app/(workspace)/purchases/actions.ts](<src/app/(workspace)/purchases/actions.ts>) | `createPurchase` |
| [src/app/(workspace)/purchases/orders/actions.ts](<src/app/(workspace)/purchases/orders/actions.ts>) | `createProcurementDraft`, `changeProcurementStatus` |
| [src/app/(workspace)/sales/actions.ts](<src/app/(workspace)/sales/actions.ts>) | `completeSale`, `returnSale`, `cancelSale` |
| [src/app/(workspace)/sales/pos-tools-actions.ts](<src/app/(workspace)/sales/pos-tools-actions.ts>) | `savePosFavorites`, `collectPosCustomerPayment` |
| [src/app/(workspace)/staff/actions.ts](<src/app/(workspace)/staff/actions.ts>) | `createStaff`, `updateStaff` |
| [src/app/(workspace)/suppliers/[id]/return-action.ts](<src/app/(workspace)/suppliers/[id]/return-action.ts>) | `submitSupplierReturn` |
| [src/app/(workspace)/suppliers/actions.ts](<src/app/(workspace)/suppliers/actions.ts>) | `createSupplier`, `updateSupplier`, `archiveSupplier`, `restoreSupplier`, `deleteArchivedSupplier`, `recordSupplierPayment` |
| [src/app/forgot-password/actions.ts](<src/app/forgot-password/actions.ts>) | `requestPasswordReset` |
| [src/app/register/actions.ts](<src/app/register/actions.ts>) | `registerStore`, `resendVerificationEmail`, `verifyEmail` |
| [src/app/reset-password/actions.ts](<src/app/reset-password/actions.ts>) | `resetPassword` |
