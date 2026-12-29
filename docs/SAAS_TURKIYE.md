# Türkiye SaaS foundation
Status: initial isolated implementation; not production-ready.
Base: 04a5619c3e670a69d9bb6618109e5664152936d5.

Existing Store is the tenant boundary. Keep current OWNER/MANAGER/CASHIER roles unchanged. Platform administrator identity and permissions must be separate, with MFA and audited support grants. Never grant implicit access to tenant financial data.

## Delivery gates
1. Inventory all authenticated reads, mutations, API routes, exports, offline authorization and backup/restore. Verify cross-tenant access.
2. Add additive billing schema and migrations: plans, immutable price versions, entitlements, subscription periods, manual payment ledger, audit events. Explicitly grandfather existing stores; no automatic expiry. Turkey-only rollout, disabled by default.
3. Build platform administration and transactional onboarding. Enforce quotas atomically and authorize all mutations server-side. No destructive changes on downgrade.
4. Integrate subscription policy into all relevant paths; read-only permits exports and legally necessary recovery. Offline committed sales must reconcile without granting new sales after lease expiry. Validate trusted timestamps and device identity.
5. Manual bank transfer reconciliation first; unique payment references and idempotent renewals. Separate platform billing from tenant accounting. No card data storage. Optional payment provider later with signed webhooks and replay protection.
6. Customer billing portal, support, public pricing, legal review, monitoring and commercial hosting review.
7. Isolated PostgreSQL migration, RBAC, tenant isolation, concurrent quota, expiry, retry, offline and backup tests; then pilot. No production migration or merge until gates pass.

Initial policy: trial and canceled renewal expire at accessUntil; active/past-due may use explicit graceUntil; suspended is read-only. UTC instants, exclusive boundaries. Trial 14 days and grace 7 days are configurable proposals, not hardcoded entitlements. Missing subscription handling must be explicitly resolved by migration and rollout policy, not silently granted for new tenants.
