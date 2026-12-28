# Müşteri 360 — Master acceptance contract

Status: implementation in progress; no production data changes authorized.

## P0 — Financial invariants
- Delivery creates sale, stock movement and applicable tax once. Collection only settles receivable; never creates a second sale or VAT event.
- Undelivered reservations are separate from delivered goods. Do not silently convert legacy monetary balances into quantities.
- Historical sale prices, discounts, VAT and units remain immutable. Current price quotes are separate; price adjustments require documented policy and legal/accounting review.
- Use existing product-credit settlement and monetary payment services. No parallel balance ledger.
- Store and customer scope on every query and mutation. OWNER/MANAGER permissions; cashier only authorized POS operations.
- Lock customer and affected documents before validating outstanding balances. Idempotency and concurrent retry tests; append-only reversals.
- No production migration, reset, deletion or deployment without separate verified release gates.

## P1 — Customer workspace
- Overview: balance, gross/net spend, returns, last visit, average basket, payment status.
- Sales: all linked documents, historical item prices, discounts, payment split, returns, stable pagination.
- Products: gross delivered, returned, net delivered by product and unit; outstanding quantity only from verified allocations.
- Open account: distinguish monetary receivable, product-credit outstanding, advances, legacy unallocated balances.
- Full and partial collection; cash/card; preview, explicit confirmation, stale balance rejection; existing settlement controls.
- Collections: original and reversed entries, document allocations and remaining balances.
- Date/payment/product filters; date semantics explicit. Exports and WhatsApp summary must match displayed scope and totals.
- Mobile, keyboard, accessibility and empty/error states.

## P2 — Intelligence
- Customer purchase frequency, repeat products, ageing, overdue exposure and collection suggestions.
- Avoid invented credit scores or attribution of anonymous sales.
- Distinguish gross revenue, net revenue, cash receipts and receivables in reports.

## Release gates
- Unit tests for decimal totals, returns, filters, allocations, stale data and pagination.
- Isolated PostgreSQL tests for tenant isolation, RBAC, concurrent payment, partial/full settlement, reversals, legacy balances, cash and journal reconciliation.
- Browser tests OWNER/MANAGER/CASHIER, mobile, forged requests, empty history and multi-page history.
- TypeScript, lint, production build and full CI. No merge before green checks and review.
- Existing PR #7 is a first increment, not completion of this contract.
