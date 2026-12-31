# Akıllı Bakkal — Foundation Master
Türkiye-first. Status: initial implementation, not release approval.

## Phase 0 — Baseline
Inventory routes, roles, data models, migrations, integrations and known issues. Reconcile open PR #7 before parallel customer changes. Verify full CI and restore test; do not reset production.

## Phase 1 — Reliability
Prioritize sales, returns, cash, inventory, customer/supplier balances and accounting. Test idempotency, concurrent transactions, offline retries, period locks, tenant isolation and decimal reconciliation. Record reproducible failures before fixes.

## Phase 2 — Regional architecture
TR default; IE is display-only until fiscal validation. Initial regional-policy module is not yet wired to transactions or store settings.
Separate UI language, jurisdiction, currency and time zone. Store legal jurisdiction and base currency are not ordinary display preferences. Existing transaction amounts must never be relabeled or converted by changing a setting.
Introduce effective-dated immutable fiscal policy versions and transaction snapshots only after schema review and migration rehearsal. Validate tax category mapping, exemptions, rounding, fiscal documents and chart of accounts with local experts. No automatic tax-rate assumptions. Unknown jurisdiction or missing policy must fail closed. Existing Turkish workflows remain unchanged until migration acceptance.
Country change for an operating store requires a controlled legal-entity transition; prefer a new store/entity with separate accounting books. Preserve historical documents and audit records.

## Phase 3 — UI/UX
Shared accessible design system, keyboard-first POS, mobile owner workspace, clear empty/loading/error states, responsive tables, contrast and focus. Browser acceptance by role and viewport.

## Phase 4 — Customer 360
Complete PR #7 and its master contract: document-level history, net returns, open accounts, allocations, collections, statements and reconciliations.

## Phase 5 — Inventory and intelligence
Reorder planning, supplier comparison, historical costs, expiry and waste, cash forecasting and explainable recommendations. No paid AI dependency required.

## Phase 6 — Commercial readiness
Pilot store, hardware integration, offline reliability, onboarding, tenant isolation, operational monitoring and verified backups. Country-specific fiscal integrations are separate releases.

## Gates for every phase
TypeScript, lint, unit, isolated PostgreSQL, relevant browser tests, production build and full CI. Report actual results and outstanding failures. No claims of complete implementation without evidence. No live data deletion, reset, migration or deployment as part of this initial foundation.
