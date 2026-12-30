# Platform operator tools — Türkiye

The existing free-first policy, isolated platform MFA session, package versioning and immutable payment/reversal records are preserved. No schema change or production migration is required.

- `/platform`: search and subscription filters, real tenant access policy, usage counts, activity and support indicators, existing plan and subscription management.
- `/platform/stores/[id]`: scoped store metadata, role counts and email verification counts, subscription/quota state, device connection and offline review summary, platform payment history. No tenant customer records, financial sales amounts, secrets, device keys or password hashes are retrieved.
- `/platform/operations`: single-query database connectivity check (not uptime), current commercial configuration, support queue, own session list and audited idempotent revocation of other own sessions. Session revocation verifies the current actor and session under transaction locks; no other administrator can be targeted.
- `/platform/audit`: exact action/target and rolling date filters, bounded pagination, Turkish labels and timestamps. No request hashes or secrets are exposed.
- `/platform/billing`: historical platform payments, business/date/status filters, gross/reversed/net summaries in the same repeatable-read transaction; reversal uses the existing guarded billing command, not a bank refund.

Production charging and enforcement flags remain unchanged. Actual payment gateway, automated statutory invoicing, provider monitoring, backup/restore operations, tenant impersonation and destructive tenant controls are not included. They require separate policy and integration design rather than bypassing existing access controls.

Validation: full unit suite 623 passed; isolated targeted PostgreSQL suite 16 passed; type and targeted lint checks; production build succeeded with 79 deployment manifests checked. Extended the existing paid-mode browser acceptance flow for scoped pages, filtered audit/payment history, responsive widths and session closure. Local Chromium executable was missing, so browser verification must run on CI before merge. No production DB credentials or records were used.
