# Akıllı Bakkal

Market operations app built with Next.js, TypeScript, PostgreSQL, Prisma, and NextAuth.

## Local development

1. Install dependencies with `pnpm install`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`, `AUTH_SECRET`, and `APP_URL`. Set `RESEND_API_KEY` and a verified `EMAIL_FROM` sender to enable password-reset and account-verification emails. Production requires HTTPS for `APP_URL` and a configured `EMAIL_FROM`.
3. Generate the Prisma client and apply reviewed local migrations:

   ```bash
   pnpm exec prisma generate
   pnpm exec prisma migrate deploy
   ```

4. Start the app with `pnpm dev`.

Do not point local development commands at a production database. Review and back up the target database before applying migrations in any shared or production environment.

## Current access and catalog features

- Owners can add, change, deactivate, and review activity for store staff. Manager and cashier accounts are scoped to their owner's store.
- A new business can register an owner account; sign-in remains disabled until its one-time email verification link is used.
- Managers and owners can manage store categories and products.
- Products accept up to 20 barcodes, one per line or separated by commas/semicolons.
- Store managers can reconcile stock counts; the update is rejected if stock changed concurrently, and the adjustment is recorded in stock history.
- Cashiers do not see purchase costs or the product-creation control.
- Login, registration, verification-resend, and password-reset requests use database-backed, hashed rate-limit buckets. Rate-limit and staff-audit tables require `prisma/migrations/20261210003200_add_rate_limit_bucket/`.
- Email verification requires the additive migration at `prisma/migrations/20261210005000_add_email_verification/`. Existing accounts are marked verified by its default; newly registered owners must verify before signing in.
- The `authVersion` migration invalidates existing sessions after password changes or staff access changes. Apply pending migrations before deploying code that reads the added database fields/tables.

## Commercial workflows

- Customer credit sales, collections, account statements, supplier purchases and payments, cash sessions, expenses, sale discounts, returns and cancellations are recorded as append-only financial history.
- Sales, stock changes, credit balances, supplier balances and linked cash movements are updated in database transactions. A per-store idempotency key prevents a retried POS checkout from recording the same sale twice.
- POS sales can split payment across cash, card, and customer credit. Refunds and cancellations reverse the original tender proportions, including the credit balance, and legacy sales and returns are backfilled by the additive payment migration.
- Owners and managers can review date-filtered sales, product performance, expenses and cash movements. CSV exports are available separately for transaction activity, cash movements and product performance.
- The new commercial schema is additive. Its migrations are intentionally not applied by this repository workflow; review them and take a verified backup before applying them to any shared database.

## Production and recovery

Before deploying:

1. Use a managed PostgreSQL database with TLS enabled and provide its connection string as `DATABASE_URL`. Do not reuse a development or production credential in source control.
2. Set `AUTH_SECRET` to a unique cryptographically random value, `APP_URL` to the canonical HTTPS origin, and configure `RESEND_API_KEY` plus a verified `EMAIL_FROM` sender. Account verification and password reset require working email delivery.
3. Configure all production variables in the deployment provider, not in `.env.example`. For self-hosted multi-instance deployments, set the same base64-encoded AES key in `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` on every instance; generate 32 random bytes with a trusted secrets tool. Keep it private and stable for the deployment.
4. Take a database backup, inspect `pnpm exec prisma migrate status`, review the pending SQL, and apply migrations through a controlled release step with `pnpm exec prisma migrate deploy`. Do not use `prisma db push` or `migrate reset` for production.
5. After deployment, verify login, email verification, staff permissions, a test sale/refund, cash close, report filtering and CSV downloads against a non-production store before opening the service to businesses.

### Backup and restore drill

Use PostgreSQL's version-compatible `pg_dump` and store the encrypted backup outside the repository with an access-controlled retention policy. In PowerShell:

```powershell
$backup = "akilli-bakkal-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
pg_dump --format=custom --no-owner --file=$backup --dbname=$env:DATABASE_URL
```

Periodically restore a backup into a **new, empty, isolated database** and verify application data before relying on it:

```powershell
createdb akilli_bakkal_restore_check
pg_restore --no-owner --dbname=akilli_bakkal_restore_check $backup
```

Do not restore over a live database or use `pg_restore --clean` as a recovery shortcut. A backup is not considered verified until a restore drill succeeds.

## Checks

```bash
pnpm lint
pnpm exec tsc --noEmit
pnpm exec prisma validate
pnpm build
```

Automated integration tests cover selected database-backed Server Actions and API routes. Passing them does not verify every workflow, email delivery, backups or restore procedures; these still require a non-production database and deployment-provider configuration.

## Database integration tests

The integration runner uses two fresh, uniquely named local Prisma Dev servers (PGlite): one tests migration compatibility with synthetic legacy records, and another applies every checked-in migration before running the Server Action/API tests. It stops and removes each server after its test phase, validates every returned URL is loopback-only, replaces `DATABASE_URL` for child processes, and never reads the application's `.env` database URL. Copy `.env.test.example` to `.env.test` and run:

```powershell
pnpm test:integration
```

The test runner reports each case and removes its temporary local server after the run. PGlite is PostgreSQL-compatible but is not the native PostgreSQL server used in production; repeat the suite against a disposable native PostgreSQL instance before go-live.

Playwright acceptance tests run with `pnpm test:e2e` and require Chromium plus a disposable local PostgreSQL database whose name starts with `akilli_bakkal_acceptance_test_`. They start Next.js on `127.0.0.1:3100` and cover owner sign-in, product creation, cash and mixed-tender sales, stock/change, the account-neutral reset response, and a synthetic one-time reset token. Never point them at `.env` or a shared database. Actual Resend delivery requires a separately configured test API key and is not exercised by these tests.
